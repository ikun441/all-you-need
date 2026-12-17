import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {planXhsTask,executeXhsTask} from './connectors/xhs-actions.mjs';
import {readCatbusSession} from './connectors/catbus-session.mjs';
const target='https://www.xiaohongshu.com/explore/0123456789abcdef01234567?xsec_token=fixture';
test('小红书评论和回复需要主站完整笔记链接，保留目标评论字段',()=>{
  const task={platform:'xiaohongshu',kind:'reply',payload:{target,text:'正文',commentId:'c1'}};
  assert.deepEqual(planXhsTask(task).body,{feed_id:'0123456789abcdef01234567',xsec_token:'fixture',content:'正文',comment_id:'c1'});
  assert.throws(()=>planXhsTask({...task,payload:{...task.payload,target:'0123456789abcdef01234567'}}),{code:'INVALID_TARGET'});
  assert.throws(()=>planXhsTask({...task,payload:{...task.payload,rootCommentId:'root'}}),{code:'FIELD_UNAVAILABLE'});
});
test('小红书补充驱动检查浏览器接受会话后才写评论；不假设 redId 是用户 ID',async()=>{
  const calls=[];
  const sidecar=async(cookies,fn)=>{assert.equal(cookies[0].name,'web_session');return fn(async(path,body)=>{calls.push(path);if(path.endsWith('status'))return{is_logged_in:true};assert.equal(body.content,'正文');return{success:true};});};
  const result=await executeXhsTask({platform:'xiaohongshu',kind:'comment',payload:{target,text:'正文'}},{expectedUserId:'uid',accountAlias:'fixture',sidecar,sessionReader:async()=>({cookies:[{name:'web_session',value:'not-real'}]})});
  assert.equal(result.provider,'xiaohongshu-mcp');assert.equal(calls.length,2);
  await assert.rejects(executeXhsTask({platform:'xiaohongshu',kind:'comment',payload:{target,text:'正文'}},{sidecar:async(c,fn)=>fn(async()=>({is_logged_in:false})),sessionReader:async()=>({cookies:[]})}),{code:'ACCOUNT_REAUTH_REQUIRED'});
});
test('Catbus 会话桥只读、限定 alias 和身份，拒绝创作者 Cookie 冒充主站会话',async()=>{
  const home=await mkdtemp(join(tmpdir(),'ayn-session-'));try{
    const dir=join(home,'auth','xhs','web');await mkdir(dir,{recursive:true});const path=join(dir,'fixture.json');
    const data={schema:1,platform:'xhs',endpoint:'web',account:'fixture',user:{id:'uid'},scopes:{main:{cookies:[{name:'web_session',value:'s',domain:'.xiaohongshu.com'}]},creator:{cookies:[]}}};
    await writeFile(path,JSON.stringify(data));const read=()=>readCatbusSession('xhs','fixture','uid',{home});assert.equal((await read()).cookies.length,1);
    await assert.rejects(readCatbusSession('xhs','../fixture','uid',{home}),{code:'INVALID_PROVIDER_ACCOUNT'});
    await assert.rejects(readCatbusSession('xhs','fixture','other',{home}),{code:'PROVIDER_IDENTITY_MISMATCH'});
    data.scopes.main.cookies=[];data.scopes.creator.cookies=[{name:'web_session',value:'creator',domain:'.xiaohongshu.com'}];await writeFile(path,JSON.stringify(data));await assert.rejects(read(),{code:'PROVIDER_SESSION_INCOMPLETE'});
  }finally{await rm(home,{recursive:true,force:true});}
});
