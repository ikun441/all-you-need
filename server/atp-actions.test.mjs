import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {executeAtpTask,planAtpTask} from './connectors/atp-actions.mjs';
test('微博补充驱动匹配统一评论/回复契约，拒绝不支持字段',()=>{
  const task={platform:'weibo',kind:'reply',payload:{target:'123456',text:'内容',commentId:'999'}};
  assert.deepEqual(planAtpTask(task).args,['123456','-','--reply-to','999']);
  assert.throws(()=>planAtpTask({...task,payload:{...task.payload,rootCommentId:'1'}}),{code:'FIELD_UNAVAILABLE'});
  assert.throws(()=>planAtpTask({...task,payload:{...task.payload,target:'https://evil.invalid/x'}}),{code:'INVALID_TARGET'});
});
test('闲鱼 ATP 搜索把目标数和时间范围映射到实际 CLI 选项',()=>{
  assert.deepEqual(planAtpTask({platform:'xianyu',kind:'collect',payload:{searchTerm:'复古相机',searchTime:'week',targetCount:25}}).args,['复古相机','--limit','25','--since','7d']);
  assert.deepEqual(planAtpTask({platform:'xianyu',kind:'collect',payload:{searchTerm:'复古相机',searchTime:'all',targetCount:25}}).args,['复古相机','--limit','25']);
  assert.throws(()=>planAtpTask({platform:'xianyu',kind:'collect',payload:{searchTerm:'复古相机',searchTime:'invalid',targetCount:25}}),{code:'TIME_RANGE_UNAVAILABLE'});
});
test('微博补充驱动先验证在线身份，以 stdin 发送正文并清理临时会话',async()=>{
  let home;const calls=[];
  const run=async(bin,args,options)=>{home=options.env.ATP_HOME;calls.push(args);const session=JSON.parse(await readFile(join(home,'config','weibo','session.json')));assert.equal(session.cookies.SUB,'fixture');assert.deepEqual(session.extra,{});if(args.includes('whoami'))return{ok:true,data:{id:'u1'}};assert.equal(options.input,'正文');return{ok:true,data:{ok:true,id:'comment1'}};};
  const result=await executeAtpTask({platform:'weibo',kind:'comment',payload:{target:'123',text:'正文'}},{accountAlias:'test',expectedUserId:'u1',run,sessionReader:async()=>({cookies:[{name:'SUB',value:'fixture'}]})});
  assert.equal(result.provider,'atp');assert.equal(calls.length,2);await assert.rejects(readFile(join(home,'config','weibo','session.json')),{code:'ENOENT'});
});
test('微博补充驱动身份错误时不执行写入',async()=>{
  let count=0;
  await assert.rejects(executeAtpTask({platform:'weibo',kind:'comment',payload:{target:'123',text:'正文'}},{accountAlias:'test',expectedUserId:'u1',sessionReader:async()=>({cookies:[{name:'SUB',value:'fixture'}]}),run:async()=>{count++;return{ok:true,data:{id:'u2'}};}}),{code:'PROVIDER_IDENTITY_MISMATCH'});
  assert.equal(count,1);
});
test('B站 ATP 身份桥使用上游 canonical bili session 目录后才执行消息发送',async()=>{
  let sessionPath;const calls=[];
  const result=await executeAtpTask({platform:'bilibili',kind:'message',payload:{recipientId:'12345',text:'消息'}},{accountAlias:'test',expectedUserId:'u1',sessionReader:async()=>({cookies:[{name:'SESSDATA',value:'fixture'}]}),run:async(_bin,args,options)=>{calls.push(args);if(args.includes('whoami')){sessionPath=join(options.env.ATP_HOME,'config','bili','session.json');assert.equal(JSON.parse(await readFile(sessionPath)).cookies.SESSDATA,'fixture');return{ok:true,data:{id:'u1'}};}assert.equal(options.input,'消息');return{ok:true,data:{ok:true}};}});
  assert.equal(result.provider,'atp');assert.deepEqual(calls[1].slice(2,5),['bilibili','send','12345']);await assert.rejects(readFile(sessionPath),{code:'ENOENT'});
});
