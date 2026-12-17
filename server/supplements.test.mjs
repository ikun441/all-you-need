import test from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const root = await mkdtemp(join(tmpdir(), "ayn-atp-test-"));
const executable = join(root, "fake-atp");
await writeFile(executable, `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('atp 0.3.0-test'); process.exit(0); }
if (args.includes('--help')) {
  const platform = args.find(value => ['weibo', 'kuaishou', 'bili', 'xianyu'].includes(value));
  const commands = { weibo: 'comment', kuaishou: 'comment', bili: 'send', xianyu: 'search' };
  console.log(['Commands:', '  login       Log in', '  ' + (commands[platform] || 'help') + '       Supported action', 'Options:', '  --help'].join(String.fromCharCode(10)));
  process.exit(0);
}
const home = process.env.ATP_HOME;
fs.mkdirSync(path.join(home, 'cache', 'weibo'), { recursive: true });
fs.writeFileSync(path.join(home, 'cache', 'weibo', 'login-qr.svg'), '<svg>fixture</svg>');
if (process.env.FAKE_ATP_MODE === 'success') {
  fs.mkdirSync(path.join(home, 'config', 'weibo'), { recursive: true });
  fs.writeFileSync(path.join(home, 'config', 'weibo', 'session.json'), JSON.stringify({ source: 'qrcode', cookies: { SUB: 'fake-sub', SUBP: 'fake-subp' } }));
  setTimeout(() => process.exit(0), 40);
} else {
  process.on('SIGTERM', () => setTimeout(() => process.exit(0), 180));
  setInterval(() => {}, 1000);
}
`);
await chmod(executable, 0o700);
process.env.ATP_BIN = executable;
const atp = await import("./connectors/supplements.mjs?isolated-test");

test.after(async () => rm(root, { recursive: true, force: true }));

test("ATP feature detection checks each platform's actual subcommand list", () => {
  const status = atp.atpRuntimeStatus();
  assert.equal(status.available, true);
  assert.ok(status.supports.weibo.includes('comment'));
  assert.ok(status.supports.bilibili.includes('send'));
  assert.ok(status.supports.xianyu.includes('search'));
  assert.equal(status.supports.kuaishou.includes('send'), false);
});

async function waitForQr(id) {
  for (let i = 0; i < 100; i++) {
    const image = await atp.readAtpWeiboQrImage(id);
    if (image) return image;
    await delay(10);
  }
  throw new Error("fake ATP did not write its QR image");
}

test("ATP temporary Weibo QR session imports cookies then removes its private home", async () => {
  process.env.FAKE_ATP_MODE = "success";
  const id = "atp-success";
  const started = await atp.startAtpWeiboQrLogin({ id });
  const image = await waitForQr(id);
  assert.equal(image.toString(), "<svg>fixture</svg>");
  let importedCookie = null;
  const envelope = await atp.finishAtpWeiboQrLogin(id, async cookie => {
    importedCookie = cookie;
    return { ok: true };
  });
  assert.deepEqual(envelope, { ok: true });
  assert.equal(importedCookie, "SUB=fake-sub; SUBP=fake-subp");
  assert.equal(atp.getAtpWeiboQrLogin(id), null);
  await assert.rejects(readFile(started.qrPath), { code: "ENOENT" });
});

test("cancel waits for ATP exit and blocks a session that has not reached cookie import", async () => {
  process.env.FAKE_ATP_MODE = "wait";
  const id = "atp-cancel-before-import";
  const started = await atp.startAtpWeiboQrLogin({ id });
  await waitForQr(id);
  let importCalled = false;
  const completion = atp.finishAtpWeiboQrLogin(id, async () => { importCalled = true; });
  await atp.cancelAtpWeiboQrLogin(id);
  await assert.rejects(completion, /已取消/);
  assert.equal(importCalled, false);
  assert.equal(atp.getAtpWeiboQrLogin(id), null);
  await assert.rejects(readFile(started.qrPath), { code: "ENOENT" });
});

test("cancel waits for an already-started Catbus import to settle before cleanup", async () => {
  process.env.FAKE_ATP_MODE = "success";
  const id = "atp-cancel-during-import";
  const started = await atp.startAtpWeiboQrLogin({ id });
  await waitForQr(id);
  let releaseImport;
  let importStarted;
  const began = new Promise(resolve => { importStarted = resolve; });
  const gate = new Promise(resolve => { releaseImport = resolve; });
  const completion = atp.finishAtpWeiboQrLogin(id, async () => {
    importStarted();
    await gate;
    return { imported: true };
  });
  await began;
  let cancelFinished = false;
  const cancel = atp.cancelAtpWeiboQrLogin(id).then(() => { cancelFinished = true; });
  await delay(20);
  assert.equal(cancelFinished, false);
  releaseImport();
  await Promise.all([cancel, completion]);
  assert.equal(cancelFinished, true);
  await assert.rejects(readFile(started.qrPath), { code: "ENOENT" });
});
