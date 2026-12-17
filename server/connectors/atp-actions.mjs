import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readCatbusSession} from './catbus-session.mjs';
import {runJsonProcess} from './process.mjs';

const binary=process.env.ATP_BIN||resolve(fileURLToPath(new URL('../../.local-tools/bin/atp',import.meta.url)));
export function planAtpTask(task) {
  const p=task.payload;
  const fail=(message,code='FIELD_UNAVAILABLE')=>{throw Object.assign(new Error(message),{code});};
  if(task.platform==='xianyu'&&task.kind==='collect'){
    const since={all:null,day:'1d',week:'7d',month:'30d',half_year:'180d',year:'365d'}[p.searchTime];
    if(since===undefined)fail('闲鱼搜索时间范围无效','TIME_RANGE_UNAVAILABLE');
    return{provider:'atp',resource:'xianyu',action:'search',args:[p.searchTerm,'--limit',String(p.targetCount),...(since?['--since',since]:[])]};
  }
  if(task.platform==='bilibili'&&task.kind==='message'){
    const chat=p.recipientId||p.conversationId;
    if(!/^(dm:)?[0-9]+$/.test(chat||''))fail('B 站消息目标需为数字 UID 或 dm:UID','INVALID_TARGET');
    return{provider:'atp',resource:'bilibili',action:'send',args:[chat,'-']};
  }
  if(!['weibo','kuaishou'].includes(task.platform)||!['comment','reply'].includes(task.kind))fail('ATP 尚未接入此任务类型','CAPABILITY_UNAVAILABLE');
  if(!/^[a-z0-9]+$/i.test(p.target||'')){
    let url;try{url=new URL(p.target);}catch{}
    const hosts=task.platform==='weibo'?['weibo.com','www.weibo.com','m.weibo.cn']:['www.kuaishou.com','kuaishou.com','v.kuaishou.com','www.kwai.com'];
    if(!url||url.protocol!=='https:'||!hosts.includes(url.hostname)||url.username||url.password)fail('目标需为内容 ID 或完整官方 HTTPS 链接','INVALID_TARGET');
  }
  if(p.rootCommentId)fail('此 ATP 回复只接受 commentId，不接受 rootCommentId');
  return{provider:'atp',resource:task.platform,action:'comment',args:[p.target,'-',...(task.kind==='reply'?['--reply-to',p.commentId]:[])]};
}
export async function executeAtpTask(task,{accountAlias,expectedUserId,run=runJsonProcess,sessionReader=readCatbusSession}={}) {
  const plan=planAtpTask(task);
  const {cookies}=await sessionReader(task.platform,accountAlias,expectedUserId);
  const home=await mkdtemp(join(tmpdir(),'ayn-atp-action-'));
  try {
    const sessionPlatform=task.platform==='bilibili'?'bili':task.platform;
    const dir=join(home,'config',sessionPlatform);await mkdir(dir,{recursive:true,mode:0o700});
    await writeFile(join(dir,'session.json'),JSON.stringify({cookies:Object.fromEntries(cookies.map(c=>[c.name,c.value])),extra:{},source:'catbus',saved_at:new Date().toISOString()}),{mode:0o600});
    const options={env:{...process.env,ATP_HOME:home,ATP_OUTPUT:'json'},timeout:180_000};
    const identity=await run(binary,['--json','--no-verify',task.platform,'whoami'],options);
    if(String(identity?.data?.id)!==String(expectedUserId))throw Object.assign(new Error('ATP 在线身份与所选 Catbus 账号不一致，已拒绝发送'),{code:'PROVIDER_IDENTITY_MISMATCH'});
    const result=await run(binary,['--json','--no-verify',plan.resource,plan.action,...plan.args],{...options,input:task.kind==='collect'?undefined:task.payload.text});
    if(result?.data?.ok===false||result?.data?.success===false)throw Object.assign(new Error('ATP 返回平台动作失败'),{code:'PROVIDER_REQUEST_FAILED'});
    return {data:result.data,provider:'atp'};
  } finally {await rm(home,{recursive:true,force:true});}
}
