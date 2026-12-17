import {spawn} from 'node:child_process';
import {existsSync,readFileSync} from 'node:fs';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import {readCatbusSession} from './catbus-session.mjs';

const root=resolve(fileURLToPath(new URL('../..',import.meta.url)));
const binary=process.env.XHS_MCP_BIN||join(root,'.local-tools','bin',process.platform==='win32'?'xiaohongshu-mcp.exe':'xiaohongshu-mcp');
function fail(message,code='XHS_PROVIDER_ERROR'){return Object.assign(new Error(message),{code});}
export function xhsRuntimeStatus(){
  let version=null;try{version=JSON.parse(readFileSync(join(root,'.local-tools','xhs.json'),'utf8')).version;}catch{}
  return{available:existsSync(binary),version,binary,error:existsSync(binary)?null:'小红书评论驱动未安装：npm run setup:xhs'};
}
export function planXhsTask(task){
  if(task.platform!=='xiaohongshu'||!['comment','reply'].includes(task.kind))throw fail('小红书补充驱动不支持此任务','CAPABILITY_UNAVAILABLE');
  const p=task.payload;let url;try{url=new URL(p.target);}catch{}
  const match=url?.pathname.match(/^\/(?:explore|discovery\/item)\/([a-f0-9]{24})\/?$/i);
  if(!url||url.protocol!=='https:'||!['xiaohongshu.com','www.xiaohongshu.com'].includes(url.hostname)||url.username||url.password||!match||!url.searchParams.get('xsec_token'))throw fail('小红书评论需要包含 xsec_token 的完整笔记 HTTPS 链接','INVALID_TARGET');
  if(p.rootCommentId)throw fail('小红书补充驱动只接受目标 commentId，不接受 rootCommentId','FIELD_UNAVAILABLE');
  const body={feed_id:match[1],xsec_token:url.searchParams.get('xsec_token'),content:p.text};
  if(task.kind==='reply')body.comment_id=p.commentId;
  return{provider:'xiaohongshu-mcp',resource:'feeds',action:task.kind==='reply'?'comment/reply':'comment',body};
}
async function freePort(){const server=createServer();await new Promise((r,j)=>{server.once('error',j);server.listen(0,'127.0.0.1',r);});const port=server.address().port;await new Promise(r=>server.close(r));return port;}
export async function withXhsSidecar(cookies,callback,{startupTimeout=300_000}={}){
  if(!xhsRuntimeStatus().available)throw fail('请先安装小红书补充驱动：npm run setup:xhs','XHS_REQUIRED');
  const home=await mkdtemp(join(tmpdir(),'ayn-xhs-'));const path=join(home,'cookies.json');
  await writeFile(path,JSON.stringify(cookies.map(c=>({name:c.name,value:c.value,domain:c.domain,path:c.path||'/',...(c.expires>0?{expires:c.expires}:{})}))),{mode:0o600});
  const token=randomBytes(32).toString('base64url');const port=await freePort();
  const child=spawn(binary,['-headless=true','-port','127.0.0.1:'+port],{cwd:home,env:{...process.env,COOKIES_PATH:path,AUTH_TOKEN:token},stdio:['ignore','ignore','pipe'],detached:process.platform!=='win32',windowsHide:true});
  let exited=false,outputBytes=0;const closed=new Promise(r=>{child.once('close',()=>{exited=true;r();});});
  child.once('error',()=>{});
  const signal=name=>{try{if(process.platform!=='win32'&&child.pid)process.kill(-child.pid,name);else child.kill(name);}catch{}};
  child.stderr.on('data',c=>{outputBytes+=c.length;if(outputBytes>4*1024*1024)signal('SIGTERM');});
  const request=async(pathname,body)=>{
    const r=await fetch('http://127.0.0.1:'+port+pathname,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(120_000)});
    const value=await r.json();if(!r.ok||value.success!==true)throw fail('小红书驱动请求失败；请检查主站登录态或平台验证要求','XHS_REQUEST_FAILED');return value.data;
  };
  const groupAlive=()=>{
    if(process.platform==='win32'||!child.pid)return!exited;
    try{process.kill(-child.pid,0);return true;}catch{return false;}
  };
  try{
    let healthy=false;const deadline=Date.now()+startupTimeout;
    while(Date.now()<deadline&&!exited){try{await request('/health');healthy=true;break;}catch{await delay(300);}}
    if(!healthy)throw fail('小红书驱动未启动；首次运行需完成上游内置浏览器下载','XHS_START_FAILED');
    return await callback(request);
  } finally {
    signal('SIGTERM');
    const deadline=Date.now()+1500;
    while((!exited||groupAlive())&&Date.now()<deadline)await delay(50);
    if(!exited||groupAlive())signal('SIGKILL');
    if(!exited)await closed;
    await rm(home,{force:true,recursive:true});
  }
}
export async function executeXhsTask(task,{accountAlias,expectedUserId,sidecar=withXhsSidecar,sessionReader=readCatbusSession}={}){
  const plan=planXhsTask(task);const {cookies}=await sessionReader('xhs',accountAlias,expectedUserId);
  return sidecar(cookies,async request=>{
    // /user/me exposes redId (a public vanity ID), not the platform user ID.
    // Identity is anchored by the read-only Catbus session and caller's online
    // dual-account check; the isolated browser must also accept that session.
    const login=await request('/api/v1/login/status');
    if(login?.is_logged_in!==true)throw fail('补充驱动未识别 Catbus 小红书主站登录态','ACCOUNT_REAUTH_REQUIRED');
    const data=await request('/api/v1/feeds/'+plan.action,plan.body);
    if(data?.success!==true)throw fail('小红书未确认评论操作成功，请检查平台后重试','XHS_ACTION_UNCONFIRMED');
    return{provider:'xiaohongshu-mcp',data};
  });
}
