import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = await mkdtemp(join(tmpdir(), 'ayn-catbus-adapter-'));
const binary = join(root, 'fake-catbus.mjs');
await writeFile(binary, `#!/usr/bin/env node
const args = process.argv.slice(2);
const mode = args.includes('qrcode') ? 'qr' : args[0];
if (mode === 'success') { process.stdout.write(JSON.stringify({ok:true,data:{works:true}})); process.exit(0); }
if (mode === 'stdin') { let text=''; for await (const chunk of process.stdin) text += chunk; process.stdout.write(JSON.stringify({ok:true,data:{length:text.length}})); process.exit(0); }
if (mode === 'malformed') { process.stdout.write('not json sessionid=plain-secret'); process.exit(0); }
if (mode === 'error') { process.stdout.write(JSON.stringify({ok:false,error:{code:'AUTH_FAILED',message:'{"cookie":"plain-secret"}'}})); process.exit(0); }
if (mode === 'empty-stderr') { process.stderr.write('plain-secret'); process.exit(1); }
if (mode === 'input-closed') { process.stdin.destroy(); setTimeout(()=>process.exit(0),10); }
if (mode === 'large') { process.stdout.write('x'.repeat(20000)); setInterval(()=>{},1000); }
if (mode === 'hang') { await import('node:fs/promises').then(fs=>fs.writeFile(process.env.CATBUS_TEST_PID, String(process.pid))); process.on('SIGTERM',()=>{}); setInterval(()=>{},1000); }
if (mode === 'qr') { process.stdout.write(JSON.stringify({ok:true,data:{started:true}})); process.on('SIGTERM',()=>{}); setInterval(()=>{},1000); }
`);
await chmod(binary, 0o755);
process.env.CATBUS_BIN = binary;
process.env.CATBUS_HOME = join(root, 'catbus-home');
process.env.CATBUS_TEST_PID = join(root, 'child.pid');
const { runCatbus, startQrLogin, forgetQrProcess } = await import('./catbus-adapter.mjs');
after(async () => rm(root, { recursive: true, force: true }));

function processExists(pid) {
  try { process.kill(pid, 0); return true; } catch (error) { if (error.code === 'ESRCH') return false; throw error; }
}

test('Catbus 子进程接受 stdin 并解析 JSON 封套', async () => {
  assert.deepEqual(await runCatbus(['success']), { ok: true, data: { works: true } });
  assert.deepEqual(await runCatbus(['stdin'], { input: 'abc' }), { ok: true, data: { length: 3 } });
});

test('无效 JSON 和上游错误不把原始凭证放进异常', async () => {
  await assert.rejects(runCatbus(['malformed']), error => {
    assert.equal(error.code, 'CATBUS_INVALID_JSON');
    assert.doesNotMatch(error.message, /plain-secret/);
    return true;
  });
  await assert.rejects(runCatbus(['error']), error => {
    assert.equal(error.code, 'AUTH_FAILED');
    assert.doesNotMatch(error.message, /plain-secret/);
    return true;
  });
  await assert.rejects(runCatbus(['empty-stderr']), error => {
    assert.equal(error.code, 'CATBUS_EMPTY_RESPONSE');
    assert.doesNotMatch(error.message, /plain-secret/);
    return true;
  });
  await assert.rejects(runCatbus(['input-closed'], { input: 'x'.repeat(2_000_000) }), { code: 'CATBUS_STDIN_ERROR' });
});

test('超时与输出超限都会终止进程并等待 close', async () => {
  await assert.rejects(runCatbus(['large'], { maxBuffer: 1024, killGrace: 20 }), { code: 'CATBUS_OUTPUT_LIMIT' });
  await assert.rejects(runCatbus(['hang'], { timeout: 500, killGrace: 20 }), { code: 'CATBUS_TIMEOUT' });
  const pid = Number(await readFile(process.env.CATBUS_TEST_PID, 'utf8'));
  assert.equal(processExists(pid), false, 'timeout should wait for the child process to exit');
});

test('同账号扫码进程互斥，取消会升级信号并等待进程关闭', async () => {
  const entry = startQrLogin('douyin', 'qr-test', { timeout: 5000, killGrace: 20 });
  assert.throws(() => startQrLogin('douyin', 'qr-test'), { code: 'QR_PROCESS_BUSY' });
  const rejected = assert.rejects(entry.promise, { code: 'CATBUS_CANCELLED' });
  await entry.cancel();
  await rejected;
  assert.equal(entry.isClosed(), true);
  forgetQrProcess('qr-test');
});
