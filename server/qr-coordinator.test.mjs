import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as flush, setTimeout as delay } from 'node:timers/promises';
import { QrCoordinator } from './qr-coordinator.mjs';
const account = { id: 'a', platform: 'xhs' };
const defer = () => { let resolve, reject; const promise = new Promise((a,b) => { resolve=a; reject=b; }); promise.catch(()=>{}); return { promise, resolve, reject }; };
function harness(options = {}) {
  const completion = defer(), events = []; let image = null; let cleanups = 0;
  const entry = { completed: completion.promise, readImage: async () => image, cancel: async () => completion.reject(new Error('cancelled')), cleanup: async () => { cleanups++; } };
  const qr = new QrCoordinator({ providers: () => ({ start: async () => entry }), onStart: async () => events.push('started'), onSuccess: async () => events.push('verified'), onFailure: async () => events.push('failed'), onCancel: async () => events.push('cancelled'), timeoutMs: 10_000, ...options });
  return { qr, completion, events, entry, image: value => image = value, cleanups: () => cleanups };
}
test('二维码实际生成之前不声称二维码已就绪；同平台只允许一个登录', async () => {
  const h=harness(); assert.equal((await h.qr.start(account)).qrReady,false);
  await assert.rejects(h.qr.start({id:'b',platform:'xhs'}), {code:'QR_PLATFORM_BUSY'});
  h.image({data:Buffer.from('qr'),contentType:'image/png'}); assert.equal((await h.qr.status('a')).qrReady,true);
  await h.qr.cancel('a'); await assert.rejects(h.qr.image('a'), {statusCode:410}); assert.equal(h.cleanups(),1);
});
test('已扫码不代表已确认，验证成功后才报告完成并清理', async () => {
  const h=harness(); h.entry.progress=()=> 'scanned'; await h.qr.start(account);
  assert.equal((await h.qr.status('a')).status,'scanned'); assert.deepEqual(h.events,['started']);
  h.completion.resolve({user:{id:'1'}}); await h.qr.sessions.get('a').completion;
  assert.equal((await h.qr.status('a')).status,'verified'); assert.deepEqual(h.events,['started','verified']); assert.equal(h.cleanups(),1);
  assert.deepEqual(await h.qr.cancel('a'),{status:'verified',qrReady:false});
});
test('同账号身份校验失败不会报告登录成功', async () => {
  const h=harness({onSuccess:async()=>{throw new Error('identity mismatch');}}); await h.qr.start(account);
  h.completion.resolve({}); await h.qr.sessions.get('a').completion;
  const status=await h.qr.status('a'); assert.equal(status.status,'failed'); assert.match(status.error,/mismatch/); assert.equal(h.cleanups(),1);
});
test('取消发生在在线校验期间，旧回调不能将账号设为可用', async () => {
  const checking=defer(); let committed=false;
  const h=harness({onSuccess:async(a,e,current)=>{await checking.promise;if(current())committed=true;}});
  await h.qr.start(account); h.completion.resolve({}); await flush();
  assert.equal((await h.qr.status('a')).status,'authenticated');
  const cancelling=h.qr.cancel('a'); await flush();
  await assert.rejects(h.qr.start({id:'b',platform:'xhs'}),{code:'QR_PLATFORM_BUSY'});
  checking.resolve(); await cancelling; await h.qr.sessions.get('a').completion;
  assert.equal(committed,false); assert.equal((await h.qr.status('a')).status,'cancelled'); assert.equal(h.cleanups(),1);
});
test('平台锁保持到取消回调和提供方清理都结束', async () => {
  const checking=defer(), cancelling=defer(), cleaning=defer(), events=[];
  const h=harness({
    onSuccess:async()=>checking.promise,
    onCancel:async()=>{events.push('cancel-start');await cancelling.promise;events.push('cancel-end');},
  });
  const originalCleanup=h.entry.cleanup;
  h.entry.cleanup=async()=>{events.push('cleanup-start');await cleaning.promise;events.push('cleanup-end');await originalCleanup();};
  await h.qr.start(account); h.completion.resolve({}); await flush();
  const ending=h.qr.cancel('a'); await flush();
  await assert.rejects(h.qr.start({id:'b',platform:'xhs'}),{code:'QR_PLATFORM_BUSY'});
  checking.resolve(); await flush(); assert.deepEqual(events,['cancel-start']);
  await assert.rejects(h.qr.start({id:'b',platform:'xhs'}),{code:'QR_PLATFORM_BUSY'});
  cancelling.resolve(); await flush(); assert.deepEqual(events,['cancel-start','cancel-end','cleanup-start']);
  await assert.rejects(h.qr.start({id:'b',platform:'xhs'}),{code:'QR_PLATFORM_BUSY'});
  cleaning.resolve(); await ending;
  assert.deepEqual(events,['cancel-start','cancel-end','cleanup-start','cleanup-end']); assert.equal(h.cleanups(),1);
  assert.equal(h.qr.sessions.get('a').busy,false);
});
test('取消等待仍在执行的 onStart，避免取消状态被迟到写入覆盖', async () => {
  const starting=defer(), events=[]; let providerStarted=false;
  const h=harness({
    onStart:async()=>{events.push('start-begin');await starting.promise;events.push('start-end');},
    onCancel:async()=>events.push('cancelled'),
    providers:()=>({start:async()=>{providerStarted=true;return h.entry;}}),
  });
  const begun=h.qr.start(account); await flush();
  const ending=h.qr.cancel('a'); await flush();
  assert.deepEqual(events,['start-begin']);
  starting.resolve(); await Promise.all([begun,ending]);
  assert.equal(providerStarted,false); assert.deepEqual(events,['start-begin','start-end','cancelled']);
  assert.equal((await h.qr.status('a')).status,'cancelled'); assert.equal(h.cleanups(),0);
});
test('创建提供方期间取消，迟到的子进程仍会被停止', async () => {
  const starting=defer(); let cancelled=false; const h=harness({providers:()=>({start:()=>starting.promise})});
  const begun=h.qr.start(account); await flush(); const cancelledPromise=h.qr.cancel('a');
  starting.resolve({...h.entry,cancel:async()=>{cancelled=true;h.completion.reject(new Error('cancel'));}});
  await Promise.all([begun,cancelledPromise]); assert.equal(cancelled,true); assert.equal(h.cleanups(),1);
});
test('无人轮询时也会超时并释放提供方', async () => {
  const h=harness({timeoutMs:15}); await h.qr.start(account); await delay(60);
  assert.equal((await h.qr.status('a')).status,'expired'); assert.equal(h.cleanups(),1); assert.deepEqual(h.events,['started','failed']);
});
test('提供方启动错误不会留下占用锁', async () => {
  let fails=true; const h=harness({providers:()=>({start:async()=>{if(fails)throw new Error('missing binary');return h.entry;}})});
  await assert.rejects(h.qr.start(account),/missing binary/); fails=false; await h.qr.start(account); await h.qr.shutdown(); assert.equal(h.cleanups(),1);
});
