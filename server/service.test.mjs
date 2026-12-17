import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
const root=await mkdtemp(join(tmpdir(),'ayn-contract-'));
process.env.ALL_YOU_NEED_DATA_DIR=join(root,'data'); process.env.CATBUS_HOME=join(root,'catbus');
process.env.CATBUS_BIN=fileURLToPath(new URL('./fixtures/fake-catbus.mjs',import.meta.url));
const svc=await import('./service.mjs'); const { handleApiRequest }=await import('./http.mjs');
const ack=async(account,id)=>writeFile(join(process.env.CATBUS_HOME,'fixture',account.catbusAccount+'.ack'),JSON.stringify({id}));
async function finished(id) {for(let n=0;n<200;n++){const s=await svc.getAccountQrStatus(id);if(['verified','failed'].includes(s.status))return s;await delay(10);}throw new Error('fixture login timeout');}
test('统一后端经过真实子进程端口与 HTTP 路由的隔离验证',async t=>{
 try {
  const {account}=await svc.stageCookie({platform:'douyin',label:'可修改',cookie:'u=alice; test_secret=never-persist'});
  await t.test('仅完成 Cookie 不可调用，Cookie 不进入工作台存储',async()=>{
    assert.equal(account.ready,false);assert.equal(account.cookieVerified,true);
    assert.doesNotMatch(await readFile(join(root,'data','runtime.json'),'utf8'),/never-persist|u=alice/);
    const {task}=await svc.createTask({platform:'douyin',kind:'collect',accountId:account.id,payload:{searchTerm:'猫',searchTime:'all',targetCount:2}});
    await assert.rejects(svc.executeTask(task.id),{code:'CONFIRMATION_REQUIRED'});
    await assert.rejects(svc.executeTask(task.id,{confirmed:true}),{code:'ACCOUNT_NOT_READY'});
  });
  await t.test('扫码交换与 Catbus 双身份在线校验完成后才可调用',async()=>{
    const begun=await svc.startAccountQr(account.id); assert.equal(begun.qrReady,false);
    for(let i=0;i<80;i++){if((await svc.getAccountQrStatus(account.id)).qrReady)break;await delay(10);}
    assert.equal((await svc.qrImage(account.id)).contentType,'image/png');
    await ack(account,'alice');const complete=await finished(account.id);assert.equal(complete.status,'verified');assert.equal(complete.account.ready,true);
    await svc.renameAccount(account.id,'工作用账号');assert.equal((await svc.getAccount(account.id)).account.label,'工作用账号');
  });
  await t.test('五种任务实际调用统一映射；采集不满目标明确为 partial',async()=>{
    const cases=[['collect',{searchTerm:'猫',searchTime:'week',targetCount:3}],['publish',{text:'隔离测试正文'}],['comment',{target:'p1',text:'隔离测试评论'}],['reply',{target:'p1',text:'隔离测试回复',commentId:'c1',rootCommentId:'r1'}],['message',{recipientId:'u2',text:'隔离测试消息'}]];
    for(const[kind,payload]of cases){
      const preview=await svc.previewTask({platform:'douyin',kind,accountId:account.id,payload});assert.equal(preview.ready,true);
      const {task}=await svc.createTask({platform:'douyin',kind,accountId:account.id,payload});const result=await svc.executeTask(task.id,{confirmed:true});
      assert.equal(result.task.status,kind==='collect'?'partial':'succeeded');
      if(kind==='collect'){assert.equal(result.result.count,2);assert.equal(result.result.targetMet,false);assert.equal(result.result.page.cursor,'last');}
    }
    const commands=(await readFile(join(process.env.CATBUS_HOME,'fixture','commands.jsonl'),'utf8')).trim().split('\n').map(JSON.parse);
    const reply=commands.find(a=>a[1]==='comment'&&a.includes('--reply-to'));assert.ok(reply.includes('--root'));
    assert.ok(commands.filter(a=>a[1]==='auth'&&a[2]==='login').every(a=>a.filter(x=>x==='--account').length===1));
  });
  await t.test('重复执行最短间隔真正生效',async()=>{
    const{task}=await svc.createTask({platform:'douyin',kind:'collect',accountId:account.id,executionInterval:'1m',payload:{searchTerm:'猫',searchTime:'all',targetCount:2}});
    await svc.executeTask(task.id,{confirmed:true});await assert.rejects(svc.executeTask(task.id,{confirmed:true}),{code:'TASK_COOLDOWN'});
    assert.equal((await svc.listTasks()).tasks.find(x=>x.id===task.id).status,'succeeded');
  });
  await t.test('扫码账号与 Cookie 账号不匹配时保持禁用',async()=>{
    const{account:b}=await svc.stageCookie({platform:'douyin',cookie:'u=bob; fake=yes'});await svc.startAccountQr(b.id);await ack(b,'charlie');
    const s=await finished(b.id);assert.equal(s.status,'failed');assert.equal(s.account.ready,false);assert.match(s.error,/不匹配/);await svc.deleteAccount(b.id);
  });
  await t.test('HTTP 参数预检、错误格式与跨来源写入门禁',async()=>{
    const call=async(path,body,origin)=>{
      const raw=Buffer.from(body);let status=0,responseBody='';
      const request={url:path,method:'POST',headers:{host:'127.0.0.1:3417','content-type':'application/json','content-length':String(raw.length),...(origin?{origin}:{})},socket:{remoteAddress:'127.0.0.1'},async *[Symbol.asyncIterator](){yield raw;}};
      const response={writeHead(code){status=code;},end(value){responseBody=value;}};
      await handleApiRequest(request,response);return{status,body:JSON.parse(responseBody)};
    };
    const v=await call('/api/tasks/preview',JSON.stringify({platform:'douyin',kind:'message',accountId:account.id,payload:{recipientId:'u2',text:'只做预检'}}));assert.equal(v.status,200);assert.equal(v.body.ready,true);
    const bad=await call('/api/tasks','null');assert.equal(bad.status,400);assert.ok(bad.body.error.code);
    const cross=await call('/api/tasks','{}','https://another.invalid');assert.equal(cross.status,403);
  });
  await t.test('完整采集结果可分页导出，预览不截断原始数据；取消阻止执行',async()=>{
    const{task}=await svc.createTask({platform:'douyin',kind:'collect',accountId:account.id,payload:{searchTerm:'many',searchTime:'all',targetCount:40}});
    const result=await svc.executeTask(task.id,{confirmed:true});assert.equal(result.result.items.length,30);
    const page=await svc.getTaskResults(task.id,{offset:30,limit:20});assert.equal(page.total,40);assert.equal(page.items.length,10);
    const exported=JSON.parse((await svc.exportTaskResults(task.id)).body);assert.equal(exported.data.length,40);
    assert.equal(exported.data.some(x=>x.cookie),false);
    assert.match((await svc.exportTaskResults(task.id,'csv')).body,/p39/);
    const verification=await svc.getVerification();assert.equal(verification.platforms.find(p=>p.id==='douyin').tasks.collect.liveVerified,true);
    const{task:pending}=await svc.createTask({platform:'douyin',kind:'collect',accountId:account.id,payload:{searchTerm:'猫',searchTime:'all',targetCount:1}});
    await svc.cancelTask(pending.id);await assert.rejects(svc.executeTask(pending.id,{confirmed:true}),{code:'TASK_CANCELLED'});
    assert.equal((await svc.getTask(pending.id)).task.status,'cancelled');
    await svc.deleteTask(task.id);await assert.rejects(svc.getTaskResults(task.id),{code:'TASK_NOT_FOUND'});
  });
  await t.test('闲鱼消息回退的真实验证证据会显示在平台状态',async()=>{
    const { updateState } = await import('./storage.mjs');
    await updateState(state => { state.verifications = [{ platform:'xianyu', kind:'message', provider:'pyxianyu', status:'succeeded', at:new Date().toISOString(), taskId:'fallback-task' }]; });
    const xianyu = (await svc.listPlatforms()).platforms.find(platform => platform.id === 'xianyu');
    assert.equal(xianyu.tasks.message.liveVerified, true);
    assert.equal(xianyu.tasks.message.lastExecution.provider, 'pyxianyu');
    const probeRow = (await svc.probeCapabilities()).rows.find(row => row.platform === 'xianyu' && row.kind === 'message');
    assert.equal(probeRow.provider, 'catbus');
    assert.equal(probeRow.lastExecutionProvider, 'pyxianyu');
  });
  await t.test('任务修改锁阻止删除与执行交错',async()=>{
    const{task}=await svc.createTask({platform:'douyin',kind:'collect',accountId:account.id,payload:{searchTerm:'猫',searchTime:'all',targetCount:1}});
    const deleting=svc.deleteTask(task.id);
    await assert.rejects(svc.executeTask(task.id,{confirmed:true}),{code:'TASK_RUNNING'});
    assert.deepEqual(await deleting,{deleted:true});
    await assert.rejects(svc.getTask(task.id),{code:'TASK_NOT_FOUND'});
  });
  await t.test('平台账号身份变化后立即要求重新认证' ,async()=>{
    await writeFile(join(process.env.CATBUS_HOME,'fixture',account.catbusAccount+'.json'),JSON.stringify({id:'changed'}));
    const{task}=await svc.createTask({platform:'douyin',kind:'comment',accountId:account.id,payload:{target:'p1',text:'测试'}});
    await assert.rejects(svc.executeTask(task.id,{confirmed:true}),{code:'ACCOUNT_REAUTH_REQUIRED'});assert.equal((await svc.getAccount(account.id)).account.ready,false);
  });
  await t.test('账号删除锁阻止并发任务在账号清理期间启动',async()=>{
    const{task}=await svc.createTask({platform:'douyin',kind:'comment',accountId:account.id,payload:{target:'p1',text:'清理竞态测试'}});
    const deleting=svc.deleteAccount(account.id);
    await assert.rejects(svc.executeTask(task.id,{confirmed:true}),{code:'ACCOUNT_BUSY'});
    assert.deepEqual(await deleting,{deleted:true});
    await assert.rejects(svc.getAccount(account.id),{code:'ACCOUNT_NOT_FOUND'});
  });
 }finally{await svc.shutdownServices();await rm(root,{recursive:true,force:true});}
});
