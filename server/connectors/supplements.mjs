import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmod, mkdtemp, readFile, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";

// ATP is used only to complete Weibo's QR exchange, which Catbus 0.3.0 does not
// implement. The resulting session is imported into Catbus, then this private
// temporary ATP home is removed. Platform actions still run through Catbus.
const sessions = new Map();
const executable = process.env.ATP_BIN || resolve(dirname(fileURLToPath(import.meta.url)), "../../.local-tools/bin/atp");
let runtimeCache = null;
const atpPlatforms = { weibo: "weibo", kuaishou: "kuaishou", bilibili: "bili", xianyu: "xianyu" };

function subcommands(help) {
  const section = help.match(/(?:^|\n)Commands:[ \t]*\r?\n([\s\S]*?)(?=\n(?:Options|Arguments):|$)/)?.[1] || "";
  return [...section.matchAll(/^[ \t]{2,}([a-z][a-z0-9-]*)[ \t]{2,}/gm)].map(match => match[1]);
}

export function atpRuntimeStatus() {
  if (runtimeCache && Date.now() - runtimeCache.at < 10_000) return runtimeCache.value;
  const result = spawnSync(executable, ["--version"], { encoding: "utf8", timeout: 2_000, windowsHide: true });
  if (result.error || result.status !== 0) {
    const value = { available: false, version: null, binary: executable, supports: {}, error: result.error?.code === "ENOENT" ? "ATP 尚未安装；运行 npm run setup:atp" : "ATP 版本检查失败" };
    runtimeCache = { at: Date.now(), value };
    return value;
  }
  const supports = {};
  for (const [platform, command] of Object.entries(atpPlatforms)) {
    const help = spawnSync(executable, ["--no-verify", command, "--help"], { encoding: "utf8", timeout: 3_000, windowsHide: true, maxBuffer: 512 * 1024 });
    supports[platform] = !help.error && help.status === 0 ? subcommands(String(help.stdout || "") + String(help.stderr || "")) : [];
  }
  const value = { available: true, version: String(result.stdout || result.stderr || "ATP 可用").trim().split(/\r?\n/)[0].slice(0, 100), binary: executable, supports, error: null };
  runtimeCache = { at: Date.now(), value };
  return value;
}

function privateError(error) {
  return error instanceof Error ? error.message.slice(0, 500) : "ATP login failed";
}

function quoteCookie(cookies) {
  if (!cookies || typeof cookies !== "object" || Array.isArray(cookies)) {
    throw new Error("ATP Weibo session has no cookie map");
  }
  const pairs = Object.entries(cookies)
    .filter(([name, value]) => /^[!#$%&'*+.^_0-9A-Za-z|~-]+$/.test(name) && typeof value === "string" && value.length > 0)
    .map(([name, value]) => name + "=" + value);
  if (!pairs.some(pair => pair.startsWith("SUB="))) throw new Error("ATP Weibo session is missing the required SUB cookie");
  return pairs.join("; ");
}

export async function startAtpWeiboQrLogin({ id = randomUUID() } = {}) {
  if (sessions.has(id)) throw new Error("An ATP login with this id is already active");
  const home = await mkdtemp(join(tmpdir(), "all-you-need-atp-weibo-"));
  await chmod(home, 0o700);
  const env = { ...process.env, ATP_HOME: home, ATP_OUTPUT: "json" };
  const child = spawn(executable, ["weibo", "login"], {
    env,
    stdio: ["ignore", "ignore", "ignore"],
    windowsHide: true,
  });
  let resolveExit;
  let rejectExit;
  const exited = new Promise((resolve, reject) => { resolveExit = resolve; rejectExit = reject; });
  exited.catch(() => {});
  let resolveClosed;
  const closed = new Promise(resolve => { resolveClosed = resolve; });
  child.once("error", error => rejectExit(new Error("无法启动 ATP：" + privateError(error))));
  child.once("close", (code, signal) => {
    resolveClosed({ code, signal });
    if (code === 0) resolveExit({ code, signal });
    else rejectExit(new Error("ATP 微博扫码登录退出（code=" + (code ?? "null") + ", signal=" + (signal ?? "none") + "）"));
  });

  const session = {
    id,
    home,
    child,
    exited,
    closed,
    qrPath: join(home, "cache", "weibo", "login-qr.svg"),
    startedAt: new Date().toISOString(),
    cancelled: false,
    importPromise: null,
    cleaned: false,
  };
  sessions.set(id, session);
  try {
    await new Promise((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", error => reject(new Error("无法启动 ATP：" + privateError(error))));
    });
    return { id, startedAt: session.startedAt, qrPath: session.qrPath };
  } catch (error) {
    await cleanupAtpWeiboQrLogin(id);
    throw error;
  }
}

export async function readAtpWeiboQrImage(id) {
  const session = sessions.get(id);
  if (!session) return null;
  try { return await readFile(session.qrPath); }
  catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

export async function finishAtpWeiboQrLogin(id, importCookieToCatbus) {
  const session = sessions.get(id);
  if (!session) throw new Error("ATP Weibo QR login session was not found");
  try {
    await session.exited;
    if (session.cancelled) throw new Error("ATP 微博扫码登录已取消");
    const raw = await readFile(join(session.home, "config", "weibo", "session.json"), "utf8");
    if (session.cancelled) throw new Error("ATP 微博扫码登录已取消");
    const saved = JSON.parse(raw);
    if (saved.source !== "qrcode") throw new Error("ATP session did not originate from QR login");
    const cookie = quoteCookie(saved.cookies);
    // The callback must pass this value over stdin to Catbus with --cookie -.
    // It must not persist or log the value.
    session.importPromise = Promise.resolve().then(() => {
      if (session.cancelled) throw new Error("ATP 微博扫码登录已取消");
      return importCookieToCatbus(cookie);
    });
    return await session.importPromise;
  } finally {
    await cleanupAtpWeiboQrLogin(id);
  }
}

export async function cancelAtpWeiboQrLogin(id) {
  const session = sessions.get(id);
  if (!session) return false;
  session.cancelled = true;
  if (session.child.exitCode == null && session.child.signalCode == null) {
    session.child.kill("SIGTERM");
    let timer;
    await Promise.race([
      session.closed,
      new Promise(resolve => { timer = setTimeout(resolve, 1_500); }),
    ]);
    clearTimeout(timer);
    if (session.child.exitCode == null && session.child.signalCode == null) {
      session.child.kill("SIGKILL");
      await session.closed;
    }
  }
  if (session.importPromise) await session.importPromise.catch(() => {});
  await cleanupAtpWeiboQrLogin(id);
  return true;
}

export async function cleanupAtpWeiboQrLogin(id) {
  const session = sessions.get(id);
  if (!session || session.cleaned) return;
  session.cleaned = true;
  sessions.delete(id);
  await rm(session.home, { recursive: true, force: true });
}

export function getAtpWeiboQrLogin(id) {
  const session = sessions.get(id);
  if (!session) return null;
  return {
    id: session.id,
    startedAt: session.startedAt,
    running: session.child.exitCode == null && !session.child.killed,
  };
}
