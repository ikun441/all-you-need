import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const platformMap = Object.freeze({
  douyin: { catbus: "douyin", name: "抖音" },
  xiaohongshu: { catbus: "xhs", name: "小红书" },
  bilibili: { catbus: "bilibili", name: "哔哩哔哩" },
  wechat_channels: { catbus: null, name: "视频号" },
  kuaishou: { catbus: "kuaishou", name: "快手" },
  weibo: { catbus: "weibo", name: "微博" },
  xianyu: { catbus: "xianyu", name: "闲鱼" },
});

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const localBin = join(projectRoot, "node_modules", ".bin", process.platform === "win32" ? "catbus.cmd" : "catbus");
const bin = process.env.CATBUS_BIN || localBin;
export const catbusBinary = bin;
const timeoutMs = Number(process.env.CATBUS_COMMAND_TIMEOUT_MS || 120_000);
export const catbusHome = resolve(process.env.CATBUS_HOME || join(homedir(), ".catbus"));
const commandProcesses = new Map();
const maxOutputBytes = 16 * 1024 * 1024;
const maxStderrBytes = 256_000;
const killGraceMs = 1500;

function commandError(message, code) { return Object.assign(new Error(message), { code }); }

function parseEnvelope(stdout, stderr = "") {
  const text = stdout.trim();
  if (!text) {
    if (stderr.trim()) throw commandError("Catbus 未返回 JSON 响应", "CATBUS_EMPTY_RESPONSE");
    return null;
  }
  let value;
  try { value = JSON.parse(text); } catch {
    // A malformed response can contain a credential; never copy it into an error or log.
    throw commandError("Catbus 返回了无法解析的 JSON 响应", "CATBUS_INVALID_JSON");
  }
  if (value && typeof value === "object" && value.ok === false) {
    const err = value.error || {};
    const code = typeof err.code === "string" && /^[A-Z][A-Z0-9_]{0,63}$/.test(err.code) ? err.code : "CATBUS_ERROR";
    throw commandError(cleanError(err.message || code), code);
  }
  return value;
}

function cleanError(message) {
  return String(message || "Catbus 命令失败")
    .replace(/(["']?(?:set-)?cookie["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}\]]+)/gi, "$1[已隐藏]")
    .replace(/(["']?(?:authorization|token|password|secret|ticket|sessdata|session(?:.?id)?|sid|ct0|csrf|api[-_]?key|passkey)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}\]]+)/gi, "$1[已隐藏]")
    .replace(/\b((?:set-)?cookie)\s*:\s*[^\r\n]*/gi, "$1: [已隐藏]")
    .slice(0, 1200);
}

/** All Catbus subprocesses share bounded output, graceful termination, and an exit barrier. */
function startCommand(args, { input, timeout = timeoutMs, maxBuffer = maxOutputBytes, killGrace = killGraceMs } = {}) {
  if (!Number.isFinite(timeout) || timeout <= 0 || !Number.isSafeInteger(maxBuffer) || maxBuffer < 1 || !Number.isFinite(killGrace) || killGrace < 0) {
    throw new TypeError("Catbus 进程限制参数无效");
  }
  if (input != null && typeof input !== "string" && !ArrayBuffer.isView(input)) throw new TypeError("Catbus stdin 只能接收文本或字节");
  // A dedicated process group also stops signing/runtime descendants that inherit the pipes.
  const processGroup = process.platform !== "win32";
  const child = spawn(bin, args, { stdio: ["pipe", "pipe", "pipe"], env: process.env, windowsHide: true, detached: processGroup });
  const out = [], err = [];
  let bytes = 0, stderrBytes = 0, closed = false, stopReason = null, killer = null;
  const signal = (name) => {
    if (!child.pid) return;
    try { if (processGroup) process.kill(-child.pid, name); else child.kill(name); } catch (error) {
      if (error.code !== "ESRCH") { try { child.kill(name); } catch { /* The close event remains the final exit barrier. */ } }
    }
  };
  const stop = (reason) => {
    if (closed || stopReason) return;
    stopReason = reason;
    signal("SIGTERM");
    killer = setTimeout(() => signal("SIGKILL"), killGrace);
  };
  const timer = setTimeout(() => stop(commandError("Catbus 命令超时", "CATBUS_TIMEOUT")), timeout);
  const promise = new Promise((resolveRun, rejectRun) => {
    child.stdout.on("data", chunk => {
      bytes += chunk.length;
      if (bytes > maxBuffer) stop(commandError("Catbus 响应超过大小限制", "CATBUS_OUTPUT_LIMIT"));
      else if (!stopReason) out.push(chunk);
    });
    child.stderr.on("data", chunk => {
      bytes += chunk.length;
      if (bytes > maxBuffer) stop(commandError("Catbus 响应超过大小限制", "CATBUS_OUTPUT_LIMIT"));
      if (!stopReason && stderrBytes < maxStderrBytes) {
        const part = chunk.subarray(0, maxStderrBytes - stderrBytes);
        err.push(part); stderrBytes += part.length;
      }
    });
    child.stdin.on("error", () => {
      if (input != null) stop(commandError("无法向 Catbus 传入请求数据", "CATBUS_STDIN_ERROR"));
    });
    child.on("error", error => {
      stopReason ||= commandError(`无法启动 Catbus（${error.code || "spawn error"}）`, "CATBUS_START_ERROR");
    });
    child.on("close", (code, exitSignal) => {
      closed = true; clearTimeout(timer); clearTimeout(killer);
      if (stopReason) return rejectRun(stopReason);
      resolveRun({ stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8"), code, signal: exitSignal });
    });
    try { child.stdin.end(input == null ? undefined : input); } catch {
      stop(commandError("无法向 Catbus 传入请求数据", "CATBUS_STDIN_ERROR"));
    }
  });
  promise.catch(() => {});
  return {
    child, promise, isClosed: () => closed,
    stderr: () => cleanError(Buffer.concat(err).toString("utf8").slice(-1200)),
    async cancel() {
      stop(commandError("Catbus 命令已取消", "CATBUS_CANCELLED"));
      try { await promise; } catch { /* Wait for close before allowing another login. */ }
    },
  };
}

function commandEnvelope(output) {
  const envelope = parseEnvelope(output.stdout, output.stderr);
  if (output.code !== 0) throw commandError(`Catbus 命令退出异常（${output.signal || output.code}）`, "CATBUS_EXIT_ERROR");
  return envelope;
}

export async function runCatbus(args, options = {}) {
  return commandEnvelope(await startCommand(args, options).promise);
}

export async function catbusAction(platform, resource, action, args = [], { account, stdin, timeout } = {}) {
  const catbusPlatform = platformMap[platform]?.catbus;
  if (!catbusPlatform) {
    const error = new Error(platform === "wechat_channels" ? "视频号尚未接入 Catbus 运行时" : "未知平台");
    error.code = "UNSUPPORTED_PLATFORM";
    throw error;
  }
  const cliArgs = [catbusPlatform, resource, action, ...args];
  if (account) cliArgs.push("--account", account);
  cliArgs.push("--output", "json");
  return runCatbus(cliArgs, { input: stdin, timeout });
}

export async function readPlatformCatalog(platform) {
  const catbusPlatform = platformMap[platform]?.catbus;
  if (!catbusPlatform) return null;
  return runCatbus(["platforms", catbusPlatform, "--output", "json"]);
}

export async function readCommandHelp(platform, resource, action, options = {}) {
  const catbusPlatform = platformMap[platform]?.catbus;
  if (!catbusPlatform) return "";
  const output = await startCommand([catbusPlatform, resource, action, "--help"], { timeout: 10_000, maxBuffer: 1024 * 1024, ...options }).promise;
  if (output.code !== 0) throw commandError("无法读取 Catbus 命令帮助", "CATBUS_HELP_ERROR");
  return output.stdout + output.stderr;
}

export function qrImagePath(platform) {
  const catbusPlatform = platformMap[platform]?.catbus;
  return catbusPlatform ? join(catbusHome, "cache", catbusPlatform, "qrcode.png") : null;
}

export function startQrLogin(platform, account, options = {}) {
  const catbusPlatform = platformMap[platform]?.catbus;
  if (!catbusPlatform) throw Object.assign(new Error("该平台暂不支持 Catbus 扫码登录"), { code: "QR_UNSUPPORTED" });
  const previous = commandProcesses.get(account);
  if (previous && !previous.isClosed()) throw commandError("该账号的扫码进程尚未结束", "QR_PROCESS_BUSY");
  const command = startCommand([catbusPlatform, "auth", "login", "--method", "qrcode", "--account", account, "--output", "json"], { timeout: 240_000, maxBuffer: 512_000, ...options });
  const promise = command.promise.then(commandEnvelope);
  promise.catch(() => {});
  const entry = { ...command, promise, startedAt: new Date().toISOString(), qrPath: qrImagePath(platform) };
  commandProcesses.set(account, entry);
  return entry;
}

export function getQrProcess(account) { return commandProcesses.get(account) || null; }
export function forgetQrProcess(account) { commandProcesses.delete(account); }
