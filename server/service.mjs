import { randomBytes } from "node:crypto";
import { access, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  catbusAction,
  catbusBinary,
  catbusHome,
  forgetQrProcess,
  getQrProcess,
  platformMap,
  qrImagePath,
  readCommandHelp,
  readPlatformCatalog,
  startQrLogin,
} from "./catbus-adapter.mjs";
import { supplementaryCapability, planSupplementary, planXianyuMessageFallback, executePlatformTask } from "./connectors/task-router.mjs";
import { xhsRuntimeStatus } from "./connectors/xhs-actions.mjs";
import { getState, updateState } from "./storage.mjs";
import { saveResult, loadResult, resultPage, resultCsv, deleteResults } from "./result-store.mjs";
import { normalizeTask, parseInterval, planTask, commandOptions } from "./task-contract.mjs";
import { QrCoordinator } from "./qr-coordinator.mjs";
import { atpRuntimeStatus, startAtpWeiboQrLogin, finishAtpWeiboQrLogin, readAtpWeiboQrImage, cancelAtpWeiboQrLogin, cleanupAtpWeiboQrLogin } from "./connectors/supplements.mjs";
import { pyxianyuRuntimeStatus } from "./connectors/pyxianyu-actions.mjs";

export const platformIds = Object.keys(platformMap);
export const taskKinds = ["collect", "publish", "comment", "reply", "message"];
const sensitiveKey = /cookie|token|secret|password|authorization|credential|session|storage.?state/i;
const helpCache = new Map();
const catalogCache = new Map();


function cleanText(value) {
  return String(value ?? "").replace(/(cookie|set-cookie|authorization|token|password|secret)\s*[:=]\s*[^\s,;]+/gi, "$1=[已隐藏]").slice(0, 1400);
}

export function stripSecrets(value) {
  if (Array.isArray(value)) return value.map(stripSecrets);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !sensitiveKey.test(key)).map(([key, item]) => [key, stripSecrets(item)]));
}

function unwrap(envelope) { return envelope?.data ?? envelope?.result?.data ?? null; }
function findUser(envelope) {
  const data = unwrap(envelope);
  return data?.user || data?.account?.user || (data?.id || data?.uid || data?.user_id ? data : null);
}
function userId(user) { return user?.id == null ? (user?.uid == null ? (user?.user_id == null ? null : String(user.user_id)) : String(user.uid)) : String(user.id); }
function findLoggedIn(envelope) {
  const data = unwrap(envelope);
  return data?.logged_in === true || data?.loggedIn === true;
}
function now() { return new Date().toISOString(); }
function newId(prefix) { return `${prefix}_${randomBytes(10).toString("hex")}`; }
function catbusAlias(id, suffix) { return `ayn_${id.replace(/[^a-z0-9]/gi, "").slice(-14).toLowerCase()}_${suffix}`; }

function publicAccount(account) {
  return {
    id: account.id, platform: account.platform, label: account.label,
    userId: account.userId || null, userName: account.userName || null, catbusAccount: account.qrAlias || null,
    cookieVerified: account.cookieVerified === true, qrVerified: account.qrVerified === true,
    ready: account.cookieVerified === true && account.qrVerified === true && account.identityMatched === true && account.status === "ready",
    status: account.status, createdAt: account.createdAt, updatedAt: account.updatedAt,
    lastError: account.lastError || null,
  };
}

function addLog(state, { platform, accountId, action, status, summary, durationMs, resultCount }) {
  state.logs.unshift({
    id: newId("log"), createdAt: now(), platform, accountId, action, status,
    summary: cleanText(summary), durationMs: Math.max(0, Math.round(durationMs || 0)),
    resultCount: Number.isInteger(resultCount) ? resultCount : null,
  });
  state.logs = state.logs.slice(0, 5000);
}

async function getCatalog(platform) {
  const cached = catalogCache.get(platform);
  if (cached && Date.now() - cached.at < 30_000) return cached.value;
  const value = await readPlatformCatalog(platform);
  catalogCache.set(platform, { at: Date.now(), value });
  return value;
}

async function commandHelp(platform, resource, action) {
  const key = `${platform}:${resource}:${action}`;
  const cached = helpCache.get(key);
  if (cached && Date.now() - cached.at < 10 * 60_000) return cached.value;
  const value = await readCommandHelp(platform, resource, action);
  helpCache.set(key, { at: Date.now(), value });
  return value;
}

function commandEntry(catalog, resource, action) {
  const commands = (unwrap(catalog)?.commands || []).filter(command => command.endpoint === "web");
  return commands.find(command => command.resource === resource && command.action === action) || null;
}

function latestVerification(verifications, platform, kind, providers) {
  const allowed = new Set(providers.filter(Boolean));
  return (verifications || [])
    .filter(value => value.platform === platform && value.kind === kind && allowed.has(value.provider))
    .sort((left, right) => {
      const rightAt = Date.parse(right.at || "");
      const leftAt = Date.parse(left.at || "");
      return (Number.isFinite(rightAt) ? rightAt : 0) - (Number.isFinite(leftAt) ? leftAt : 0);
    })[0] || null;
}

async function taskCapability(platform, kind, catalog) {
  const descriptor = {
    collect: ["item", "search"], publish: ["item", "publish"],
    comment: ["comment", "add"], reply: ["comment", "add"],
    message: ["msg", "send"],
  }[kind];
  const entry = descriptor && commandEntry(catalog, ...descriptor);
  if (!entry || entry.status !== "implemented") { const supplement = supplementaryCapability(platform, kind); if (supplement) return supplement; }
  if (!entry || entry.status !== "implemented") return { available: false, state: entry?.status === "planned" ? "planned" : "unsupported", command: descriptor?.join(" ") || null, note: entry?.note || "Catbus 当前未提供此命令" };
  let options = "";
  if (kind === "reply") options = await commandHelp(platform, ...descriptor);
  if (kind === "reply" && !options.includes("--reply-to")) return { available: false, state: "partial", command: descriptor.join(" ") , note: "Catbus 命令未声明 --reply-to" };
  const state = entry.upstream === "full" ? "supported" : entry.upstream === "partial" ? "partial" : "research_required";
  return { available: true, state, command: descriptor.join(" ") , provider: "catbus", liveVerified: false, verification: "registry_only", note: entry.note || (entry.upstream === "partial" ? "Catbus 标注为部分上游支持" : "Catbus registry 标注为已实现") };
}

export async function listPlatforms() {
  const stored = await getState();
  const atp = atpRuntimeStatus();
  const values = await Promise.all(platformIds.map(async id => {
    const info = platformMap[id];
    if (!info.catbus) return { id, name: info.name, runtime: { available: false, provider: null }, tasks: Object.fromEntries(taskKinds.map(kind => [kind, { available: false, state: "unsupported", note: "当前 Catbus 未注册此平台" }])) };
    try {
      const catalog = await getCatalog(id);
      const tasks = {};
      for (const kind of taskKinds) {
        tasks[kind] = await taskCapability(id, kind, catalog);
        if (id === "xianyu" && kind === "message") {
          const runtime = pyxianyuRuntimeStatus();
          tasks[kind].fallback = {
            provider: "pyxianyu",
            available: runtime.available,
            state: runtime.available ? "partial" : "unsupported",
            condition: "仅当 Catbus 无法映射 recipientId + itemId 商品上下文时使用",
            note: runtime.available ? "pyxianyu 已安装；真实账号调用尚未验证" : runtime.error,
          };
        }
        const evidence = latestVerification(stored.verifications, id, kind, [tasks[kind].provider || 'catbus', tasks[kind].fallback?.provider]);
        tasks[kind].lastExecution = evidence || null;
        tasks[kind].liveVerified = Boolean(evidence?.status === 'succeeded' || evidence?.status === 'partial');
        if (evidence) tasks[kind].verification = evidence.status === 'failed' ? 'live_failed' : 'live';
      }
      const searchHelp = tasks.collect.available && tasks.collect.provider === "catbus" ? await commandHelp(id, "item", "search") : "";
      const searchTime=tasks.collect.provider==='atp'&&id==='xianyu'?['all','day','week','month','half_year','year']:(commandOptions(searchHelp, "--time") || ["all"]);
      return { id, name: info.name, fields: { searchTime }, runtime: { available: true, provider: "catbus", endpoint: "web", login: id === "weibo" ? { provider: "ATP", available: atp.available, error: atp.error } : { provider: "catbus", available: true } }, tasks, commands: unwrap(catalog)?.commands || [] };
    } catch (error) {
      return { id, name: info.name, runtime: { available: false, provider: "catbus", error: cleanText(error.message) }, tasks: Object.fromEntries(taskKinds.map(kind => [kind, { available: false, state: "research_required", note: "读取 Catbus 能力目录失败" }])) };
    }
  }));
  return { platforms: values, runtime: { provider: "catbus-cli", home: "managed by Catbus" } };
}

export async function listAccounts({ platform, filter = "all" } = {}) {
  const state = await getState();
  return { accounts: state.accounts.filter(account => (!platform || platform === "all" || account.platform === platform) && (filter === "all" || account.status === filter)).map(publicAccount) };
}

export async function getAccount(id) {
  return { account: publicAccount(await findAccount(id)) };
}

export async function stageCookie({ platform, label, cookie }) {
  if (!platformIds.includes(platform) || platform === "wechat_channels") throw Object.assign(new Error("该平台暂不支持 Catbus Cookie 登录"), { code: "UNSUPPORTED_PLATFORM" });
  if (typeof cookie !== "string" || cookie.trim().length < 8 || cookie.length > 1_000_000) throw Object.assign(new Error("请粘贴有效的平台 Cookie"), { code: "INVALID_COOKIE" });
  const id = newId("acct");
  const cookieAlias = catbusAlias(id, "c");
  const qrAlias = catbusAlias(id, "q");
  const started = Date.now();
  try {
    const envelope = await catbusAction(platform, "auth", "login", ["--method", "cookie", "--cookie", "-", "--account", cookieAlias], { stdin: cookie, timeout: 90_000 });
    const user = findUser(envelope);
    const idFromCatbus = userId(user);
    if (!idFromCatbus) throw Object.assign(new Error("Catbus 未返回可用于配对扫码登录的账号 ID"), { code: "ACCOUNT_ID_MISSING" });
    const account = {
      id, platform, label: String(label || user?.name || platformMap[platform].name).trim().slice(0, 100),
      userId: idFromCatbus, userName: user?.name || user?.username || null,
      cookieAlias, qrAlias, cookieVerified: true, qrVerified: false, identityMatched: false,
      status: "cookie_verified", createdAt: now(), updatedAt: now(), lastError: null,
    };
    await updateState(state => { state.accounts.unshift(account); addLog(state, { platform, accountId: id, action: "cookie_validation", status: "success", summary: "Catbus 已校验并保存 Cookie 登录态", durationMs: Date.now() - started }); });
    return { account: publicAccount(account), message: "Cookie 已由 Catbus 校验并保存。接下来完成同一账号的扫码登录。" };
  } catch (error) {
    try { await catbusAction(platform, "auth", "logout", [], { account: cookieAlias, timeout: 30_000 }); } catch { /* Remove a partially saved Catbus credential when validation fails. */ }
    await updateState(state => addLog(state, { platform, accountId: null, action: "cookie_validation", status: "failure", summary: cleanText(error.message), durationMs: Date.now() - started }));
    throw error;
  }
}

async function findAccount(id) {
  const state = await getState();
  const account = state.accounts.find(item => item.id === id);
  if (!account) throw Object.assign(new Error("账号不存在"), { statusCode: 404, code: "ACCOUNT_NOT_FOUND" });
  return account;
}

async function readPng(file) {
  try {
    const data = await readFile(file);
    if (!data.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) throw new Error("提供方返回的不是 PNG 二维码");
    return { data, contentType: "image/png" };
  } catch (error) { if (error.code === "ENOENT") return null; throw error; }
}

const qr = new QrCoordinator({
  providers(platform) {
    if (platform === "weibo") return {
      async start(account, sessionId) {
        await startAtpWeiboQrLogin({ id: sessionId });
        return {
          completed: finishAtpWeiboQrLogin(sessionId, cookie => catbusAction("weibo", "auth", "login", ["--method", "cookie", "--cookie", "-", "--account", account.qrAlias], { stdin: cookie, timeout: 90_000 })),
          async readImage() {
            const data = await readAtpWeiboQrImage(sessionId);
            return data ? { data, contentType: "image/svg+xml" } : null;
          },
          cancel: () => cancelAtpWeiboQrLogin(sessionId),
          cleanup: () => cleanupAtpWeiboQrLogin(sessionId),
        };
      },
    };
    if (!platformMap[platform]?.catbus) return null;
    return {
      async start(account) {
        const file = qrImagePath(platform);
        await rm(file, { force: true });
        const entry = startQrLogin(platform, account.qrAlias);
        return {
          completed: entry.promise,
          readImage: () => readPng(file),
          progress: () => /\[catbus\] 已扫码/.test(entry.stderr()) ? "scanned" : "waiting_for_scan",
          cancel: () => entry.cancel(),
          async cleanup() { if (getQrProcess(account.qrAlias) === entry) forgetQrProcess(account.qrAlias); await rm(file, { force: true }); },
        };
      },
    };
  },
  async onStart(account) {
    await updateState(state => {
      const stored = state.accounts.find(item => item.id === account.id);
      if (!stored) throw Object.assign(new Error("账号已删除"), { code: "ACCOUNT_NOT_FOUND" });
      Object.assign(stored, { status: "qr_pending", qrVerified: false, identityMatched: false, updatedAt: now(), lastError: null });
      addLog(state, { platform: account.platform, accountId: account.id, action: "qr_login_started", status: "success", summary: "扫码会话已启动，最终登录态由 Catbus 管理" });
    });
  },
  async onSuccess(account, envelope, isCurrent) {
    const scannedId = userId(findUser(envelope));
    if (!scannedId || scannedId !== account.userId) throw new Error(scannedId ? "Cookie 与扫码账号 ID 不匹配，账号未启用" : "提供方未返回扫码账号 ID，无法确认同一账号");
    const [cookieStatus, qrStatus] = await Promise.all([
      catbusAction(account.platform, "auth", "status", [], { account: account.cookieAlias, timeout: 30_000 }),
      catbusAction(account.platform, "auth", "status", [], { account: account.qrAlias, timeout: 30_000 }),
    ]);
    if (![cookieStatus, qrStatus].every(value => findLoggedIn(value) && userId(findUser(value)) === account.userId)) throw new Error("扫码已完成，但 Catbus 在线身份校验未通过，请重新登录");
    if (!isCurrent()) return;
    await updateState(state => {
      if (!isCurrent()) return;
      const stored = state.accounts.find(item => item.id === account.id);
      if (!stored) return;
      Object.assign(stored, { qrVerified: true, identityMatched: true, status: "ready", lastError: null, updatedAt: now() });
      addLog(state, { platform: account.platform, accountId: account.id, action: "qr_login", status: "success", summary: "Cookie 与扫码身份一致，Catbus 在线校验通过" });
    });
  },
  async onFailure(account, message) {
    try { await catbusAction(account.platform, "auth", "logout", [], { account: account.qrAlias, timeout: 30_000 }); } catch { /* Ignore an alias that was never saved. */ }
    await updateState(state => {
    const stored = state.accounts.find(item => item.id === account.id);
    if (stored) Object.assign(stored, { status: "qr_failed", qrVerified: false, identityMatched: false, lastError: cleanText(message), updatedAt: now() });
    addLog(state, { platform: account.platform, accountId: account.id, action: "qr_login", status: "failure", summary: cleanText(message) });
    });
  },
  async onCancel(account) {
    try { await catbusAction(account.platform, "auth", "logout", [], { account: account.qrAlias, timeout: 30_000 }); } catch { /* Ignore an alias that was never saved. */ }
    await updateState(state => {
      const stored = state.accounts.find(item => item.id === account.id);
      if (stored && stored.status !== "ready") Object.assign(stored, { status: "cookie_verified", qrVerified: false, identityMatched: false, lastError: null, updatedAt: now() });
      addLog(state, { platform: account.platform, accountId: account.id, action: "qr_login_cancelled", status: "success", summary: "扫码流程已取消并清理临时登录态" });
    });
  },
});

export async function startAccountQr(id) {
  const account = await findAccount(id);
  if (activeAccounts.has(id)) throw Object.assign(new Error("账号有任务正在执行，请稍后登录"),{code:"ACCOUNT_BUSY",statusCode:409});
  activeAccounts.add(id);
  try {
  if (!account.cookieVerified) throw Object.assign(new Error("先校验 Cookie，再获取二维码"), { code: "COOKIE_REQUIRED" });
  if (account.platform === "weibo" && !atpRuntimeStatus().available) throw Object.assign(new Error("微博扫码登录依赖 ATP，请先运行 npm run setup:atp"), { code: "ATP_REQUIRED", statusCode: 503 });
  return await qr.start(account);
  } finally { activeAccounts.delete(id); }
}

export async function getAccountQrStatus(id) {
  const account = await findAccount(id);
  const result = await qr.status(id);
  const updated = await findAccount(id);
  return { ...(result || { status: publicAccount(account).ready ? "verified" : account.status, qrReady: false, error: account.lastError }), account: publicAccount(updated) };
}

export async function cancelAccountQr(id) { await findAccount(id); return qr.cancel(id); }
export async function qrImage(id) { await findAccount(id); return qr.image(id); }
export async function shutdownServices() { await qr.shutdown(); }

export async function recoverInterruptedWork() {
  await updateState(state => {
    for (const account of state.accounts) if (account.status === "qr_pending") Object.assign(account, { status: "cookie_verified", qrVerified: false, identityMatched: false, lastError: "服务重启中断了扫码，请重新获取二维码", updatedAt: now() });
    for (const task of state.tasks) if (task.status === "running") Object.assign(task, { status: "interrupted", lastError: "服务重启，无法确认上次平台动作结果。请先核对平台，避免重复发送", updatedAt: now() });
  });
}

export async function renameAccount(id, label) {
  const nextLabel = String(label || "").trim();
  if (nextLabel.length < 1 || nextLabel.length > 100) throw Object.assign(new Error("账号名称需为 1 至 100 个字符"), { code: "INVALID_LABEL" });
  const account = await findAccount(id);
  await updateState(state => { const item = state.accounts.find(value => value.id === id); item.label = nextLabel; item.updatedAt = now(); addLog(state, { platform: item.platform, accountId: id, action: "account_rename", status: "success", summary: "账号显示名称已更新" }); });
  return { account: publicAccount(await findAccount(id)) };
}

export async function deleteAccount(id) {
  const account = await findAccount(id);
  if (activeAccounts.has(id)) throw Object.assign(new Error("该账号有任务正在执行，请完成后删除"), { code: "ACCOUNT_BUSY", statusCode: 409 });
  activeAccounts.add(id);
  try {
  await cancelAccountQr(id);
  const started = Date.now();
  const errors = [];
  for (const alias of [account.cookieAlias, account.qrAlias]) {
    try { await catbusAction(account.platform, "auth", "logout", [], { account: alias }); }
    catch (error) { if (!/不存在|AUTH_REQUIRED|not found/i.test(error.message)) errors.push(cleanText(error.message)); }
  }
  if (errors.length) {
    await updateState(state => { const stored = state.accounts.find(item => item.id === id); if (stored) { stored.status = "cleanup_failed"; stored.lastError = "Catbus 凭证清理失败，可重试删除"; stored.updatedAt = now(); } addLog(state, { platform: account.platform, accountId: id, action: "account_delete", status: "failure", summary: "Catbus 凭证清理未完成", durationMs: Date.now() - started }); });
    throw Object.assign(new Error(`Catbus 凭证清理失败：${errors.join("；")}`), { statusCode: 502 });
  }
  await updateState(state => { state.accounts = state.accounts.filter(item => item.id !== id); addLog(state, { platform: account.platform, accountId: id, action: "account_delete", status: "success", summary: "账号记录与 Catbus 凭证已清理", durationMs: Date.now() - started }); });
  qr.sessions.delete(id); forgetQrProcess(account.qrAlias);
  return { deleted: true };
  } finally { activeAccounts.delete(id); }
}

function publicTask(task) {
  return { ...task, lastResult: task.lastResult ? stripSecrets(task.lastResult) : null };
}

export async function createTask(input) {
  input = normalizeTask(input, platformIds);
  const account = await findAccount(input.accountId);
  if (account.platform !== input.platform) throw Object.assign(new Error("所选账号的平台与任务平台不一致"), { code: "ACCOUNT_PLATFORM_MISMATCH" });
  const task = { id: newId("task"), platform: input.platform, kind: input.kind, accountId: input.accountId, payload: stripSecrets(input.payload || {}), executionInterval: input.executionInterval || null, createdAt: now(), updatedAt: now(), status: "queued", lastResult: null, lastError: null };
  await updateState(state => { state.tasks.unshift(task); addLog(state, { platform: task.platform, accountId: task.accountId, action: `task_created_${task.kind}`, status: "success", summary: "任务已保存，尚未执行" }); });
  return { task: publicTask(task) };
}

export async function listTasks({ platform, kind, accountId, limit = 100 } = {}) {
  const state = await getState();
  const n = Math.min(500, Math.max(1, Number(limit) || 100));
  return { tasks: state.tasks.filter(task => (!platform || platform === "all" || task.platform === platform) && (!kind || kind === "all" || task.kind === kind) && (!accountId || accountId === "all" || task.accountId === accountId)).slice(0, n).map(publicTask) };
}

async function assertAccountReady(id) {
  const account = await findAccount(id);
  if (!account.cookieVerified || !account.qrVerified || !account.identityMatched || !account.cookieAlias || !account.qrAlias || account.status !== "ready") throw Object.assign(new Error("账号尚未完成 Cookie 与扫码双重验证"), { code: "ACCOUNT_NOT_READY" });
  const [cookieStatus, qrStatus] = await Promise.all([
    catbusAction(account.platform, "auth", "status", [], { account: account.cookieAlias, timeout: 30_000 }),
    catbusAction(account.platform, "auth", "status", [], { account: account.qrAlias, timeout: 30_000 }),
  ]);
  if (!findLoggedIn(cookieStatus) || !findLoggedIn(qrStatus) || userId(findUser(cookieStatus)) !== account.userId || userId(findUser(qrStatus)) !== account.userId) {
    await updateState(state => { const stored = state.accounts.find(item => item.id === id); if (stored) { stored.status = "reauth_required"; stored.qrVerified = false; stored.updatedAt = now(); } });
    throw Object.assign(new Error("Catbus 在线校验失败或身份已变化，请重新完成双重验证"), { code: "ACCOUNT_REAUTH_REQUIRED" });
  }
  return account;
}

async function buildCatbusAction(task) {
  const capability = await taskCapability(task.platform, task.kind, await getCatalog(task.platform));
  if (!capability.available) throw Object.assign(new Error(platformMap[task.platform].name + " 当前未接入此任务能力：" + capability.note), { code: "CAPABILITY_UNAVAILABLE" });
  if (capability.provider !== "catbus") return planSupplementary(task, capability.provider);
  const [resource, action] = capability.command.split(" ");
  try { return { ...planTask(task, await commandHelp(task.platform, resource, action)), provider: "catbus" }; }
  catch (error) {
    const fallback = planXianyuMessageFallback(task, error, pyxianyuRuntimeStatus().available);
    if (fallback) return fallback;
    throw error;
  }
}

export async function previewTask(input) {
  const task = normalizeTask(input, platformIds);
  const account = await findAccount(task.accountId);
  if (account.platform !== task.platform) throw Object.assign(new Error("账号与任务平台不一致"), { code: "ACCOUNT_PLATFORM_MISMATCH" });
  const command = await buildCatbusAction(task);
  return { platform: task.platform, kind: task.kind, account: publicAccount(account), ready: publicAccount(account).ready, provider: command.provider, command: command.resource + " " + command.action, parameters: task.payload, minimumIntervalMs: parseInterval(task.executionInterval), note: "参数映射已通过；没有调用平台动作。执行时仍会在线校验两种登录态。" };
}

const activeTasks = new Set();
const taskMutations = new Set();
const activeAccounts = new Set();
export async function executeTask(id, { confirmed } = {}) {
  if (confirmed !== true) throw Object.assign(new Error("执行前必须明确确认 confirmed=true"), { code: "CONFIRMATION_REQUIRED" });
  if (activeTasks.has(id) || taskMutations.has(id)) throw Object.assign(new Error("该任务正在执行或修改"), { statusCode: 409, code: "TASK_RUNNING" });
  activeTasks.add(id);
  let task;
  let lockedAccount = null;
  let dispatched = false;
  let provider = "catbus";
  const runId = newId("run");
  const started = Date.now();
  try {
    task = await findTask(id);
    if (task?.status === "cancelled") throw Object.assign(new Error("任务已取消"),{code:"TASK_CANCELLED",statusCode:409});
    if (!task) throw Object.assign(new Error("任务不存在"), { statusCode: 404, code: "TASK_NOT_FOUND" });
    if (activeAccounts.has(task.accountId)) throw Object.assign(new Error("该账号还有任务在执行，请稍后再试"), { statusCode: 409, code: "ACCOUNT_BUSY" });
    activeAccounts.add(task.accountId); lockedAccount = task.accountId;
    const interval = parseInterval(task.executionInterval);
    const remaining = interval && task.lastAttemptAt ? interval - (Date.now() - Date.parse(task.lastAttemptAt)) : 0;
    if (remaining > 0) throw Object.assign(new Error("尚未达到再次执行的最短间隔，还需 " + Math.ceil(remaining / 1000) + " 秒"), { code: "TASK_COOLDOWN", statusCode: 409 });
    const command = await buildCatbusAction(task);
    provider = command.provider;
    const account = await assertAccountReady(task.accountId);
    if (account.platform !== task.platform) throw Object.assign(new Error("账号与任务平台不一致"), { code: "ACCOUNT_PLATFORM_MISMATCH" });
    await updateState(next => {
      const stored = next.tasks.find(item => item.id === id);
      Object.assign(stored, { status: "running", updatedAt: now(), lastAttemptAt: now(), lastError: null });
      addLog(next, { platform: task.platform, accountId: task.accountId, action: "task_execute_" + task.kind, status: "success", summary: "统一参数校验、账号双重在线验证通过，开始执行" });
    });
    dispatched = true;
    const response = await executePlatformTask(task, command, account);
    const data = response.data;
    if (data?.ok === false || data?.success === false) throw Object.assign(new Error("平台未确认操作成功"), {code:"PLATFORM_ACTION_FAILED"});
    const list = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : null;
    if (task.kind === "collect" && !list) throw new Error("Catbus 返回了无法识别的采集结果");
    const targetMet = list ? list.length >= task.payload.targetCount : null;
    await saveResult(id, runId, { taskId:id, runId, platform:task.platform, kind:task.kind, provider, createdAt:now(), data:stripSecrets(data), page:response.page ?? data?.page ?? null });
    const result = stripSecrets(list ? { count: list.length, targetCount: task.payload.targetCount, targetMet, items: list.slice(0, 30), previewLimit: 30, page: response.page ?? data?.page ?? null } : data);
    await updateState(next => {
      const stored = next.tasks.find(item => item.id === id);
      Object.assign(stored, { status: targetMet === false ? "partial" : "succeeded", updatedAt: now(), lastResult: result, lastError: null, lastRunId:runId });
      stored.runs = [{id:runId,provider,status:targetMet === false ? 'partial':'succeeded',createdAt:now(),count:list?.length ?? null},...(stored.runs||[])].slice(0,100);
      next.verifications = [{platform:task.platform,kind:task.kind,accountId:task.accountId,taskId:id,runId,provider,status:targetMet===false?'partial':'succeeded',at:now(),count:list?.length??null},...(next.verifications||[]).filter(v=>!(v.platform===task.platform&&v.kind===task.kind&&v.provider===provider))].slice(0,1000);
      addLog(next, { platform: task.platform, accountId: task.accountId, action: "task_execute_" + task.kind, status: "success", summary: targetMet === false ? "采集返回数量少于目标，结果已保留" : provider + " 命令执行成功", durationMs: Date.now() - started, resultCount: list?.length });
    });
    return { task: publicTask(await findTask(id)), result };
  } catch (error) {
    if (task) await updateState(next => {
      const stored = next.tasks.find(item => item.id === id);
      if (stored && !["TASK_COOLDOWN", "ACCOUNT_BUSY", "TASK_CANCELLED"].includes(error.code)) Object.assign(stored, { status: "failed", updatedAt: now(), lastError: cleanText(error.message) + (dispatched ? "；已请求平台，重试前请核对是否已发送成功。" : "") });
      if(dispatched) next.verifications = [{platform:task.platform,kind:task.kind,accountId:task.accountId,taskId:id,runId,provider,status:'failed',at:now(),error:cleanText(error.message)},...(next.verifications||[]).filter(v=>!(v.platform===task.platform&&v.kind===task.kind&&v.provider===provider))].slice(0,1000);
      addLog(next, { platform: task.platform, accountId: task.accountId, action: "task_execute_" + task.kind, status: "failure", summary: cleanText(error.message), durationMs: Date.now() - started });
    });
    throw error;
  } finally { activeTasks.delete(id); if (lockedAccount) activeAccounts.delete(lockedAccount); }
}

async function findTask(id) { const state = await getState(); return state.tasks.find(item => item.id === id); }

export async function listLogs({ platform, accountId, status, limit = 200 } = {}) {
  const state = await getState();
  const n = Math.min(1000, Math.max(1, Number(limit) || 200));
  return { logs: state.logs.filter(log => (!platform || platform === "all" || log.platform === platform) && (!accountId || accountId === "all" || log.accountId === accountId) && (!status || status === "all" || log.status === status)).slice(0, n) };
}

export async function getMcpSettings() {
  const state = await getState();
  if (!state.mcp) {
    const initial = { enabled: false, bind: "127.0.0.1", port: 3418, url: "http://127.0.0.1:3418/mcp", path: "/mcp", token: randomBytes(32).toString("base64url"), updatedAt: now() };
    await updateState(next => { next.mcp = initial; });
    return { ...initial };
  }
  return { ...state.mcp };
}

export async function saveMcpSettings(input) {
  const current = await getMcpSettings();
  const bind = input.bind === "0.0.0.0" ? "0.0.0.0" : "127.0.0.1";
  const port = Number(input.port);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Object.assign(new Error("MCP 端口需在 1024–65535 之间"), { code: "INVALID_PORT" });
  let url;
  try { url = new URL(String(input.url || "")); } catch { throw Object.assign(new Error("请输入有效的 Agent 访问 URL"), { code: "INVALID_URL" }); }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash || !url.pathname.startsWith("/")) throw Object.assign(new Error("访问 URL 必须是 HTTP(S) URL，并且不能包含凭证、查询参数或片段"), { code: "INVALID_URL" });
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/$/, "") : "/mcp";
  const token = String(input.token || "");
  if (token.length < 32 || token.length > 128) throw Object.assign(new Error("访问令牌长度需为 32 至 128 个字符"), { code: "INVALID_TOKEN" });
  const next = { enabled: input.enabled === true, bind, port, url: `${url.protocol}//${url.host}${path}`, path, token, updatedAt: now() };
  await updateState(state => { state.mcp = next; });
  return { ...current, ...next };
}

export async function listDependencies() {
  const state = await getState();
  let catbusAvailable = true;
  try { await access(catbusBinary); } catch { catbusAvailable = false; }
  const atp = atpRuntimeStatus();
  const xhs = xhsRuntimeStatus();
  const pyxianyu = pyxianyuRuntimeStatus();
  return { dependencies: [
    { name: "catbus-cli", version: "0.3.0", status: catbusAvailable ? "available" : "missing", license: "MIT", repository: "cv-cat/catbus", role: "Cookie 登录态保存、身份在线校验及平台动作运行时" },
    { name: "atp", version: atp.version, status: atp.available ? "available" : "optional_missing", license: "MIT", repository: "WindustH/atp", role: "微博扫码补充及评论/回复驱动；认证最终保存到 Catbus", error: atp.error },
    { name: "xiaohongshu-mcp", version:xhs.version, status:xhs.available ? "available":"optional_missing", license:"Apache-2.0", repository:"xpzouying/xiaohongshu-mcp", role:"小红书评论/回复；隔离使用 Catbus 主站 Cookie", error:xhs.error },
    { name: "pyxianyu", version:pyxianyu.version || "1.0.0", status:pyxianyu.available ? "available":"optional_missing", license:"MIT", repository:"DoLovya/pyxianyu", role:"闲鱼会话消息发送；仅支持 recipientId + itemId，隔离使用 Catbus 主站 Cookie", error:pyxianyu.error },
  ], accountCount: state.accounts.length, note: "Catbus 负责认证与主驱动；缺失评论由已安装 ATP / 小红书 sidecar 补充。其余仓库仅参考。" };
}

export async function getTask(id) {
  const task=await findTask(id);
  if(!task) throw Object.assign(new Error('任务不存在'),{code:'TASK_NOT_FOUND',statusCode:404});
  return {task:publicTask(task)};
}
export async function getTaskResults(id, options={}) {
  const {task}=await getTask(id);
  if(!task.lastRunId) throw Object.assign(new Error('任务尚无执行结果'),{code:'RESULT_NOT_FOUND',statusCode:404});
  return resultPage(await loadResult(id,task.lastRunId),options);
}
export async function exportTaskResults(id,format='json') {
  const {task}=await getTask(id);
  if(!task.lastRunId) throw Object.assign(new Error('任务尚无执行结果'),{code:'RESULT_NOT_FOUND',statusCode:404});
  if(!['json','csv'].includes(format)) throw Object.assign(new Error('导出格式仅支持 json/csv'),{code:'INVALID_FORMAT',statusCode:400});
  const result=await loadResult(id,task.lastRunId);
  return {body:format==='csv'?resultCsv(result):JSON.stringify(result,null,2),contentType:format==='csv'?'text/csv; charset=utf-8':'application/json; charset=utf-8',filename:id+'.'+format};
}
export async function cancelTask(id) {
  if(activeTasks.has(id)||taskMutations.has(id)) throw Object.assign(new Error('执行中或修改中的任务不能取消'),{code:'TASK_RUNNING',statusCode:409});
  taskMutations.add(id);
  try {
    await getTask(id);
    await updateState(state=>{const task=state.tasks.find(v=>v.id===id);if(!['queued','draft'].includes(task.status)) throw Object.assign(new Error('只有待执行任务可以取消'),{code:'TASK_NOT_PENDING',statusCode:409});task.status='cancelled';task.updatedAt=now();});
    return getTask(id);
  } finally { taskMutations.delete(id); }
}
export async function deleteTask(id) {
  if(activeTasks.has(id)||taskMutations.has(id)) throw Object.assign(new Error('执行中或修改中的任务不能删除'),{code:'TASK_RUNNING',statusCode:409});
  taskMutations.add(id);
  try {
    await getTask(id); await deleteResults(id);
    await updateState(state=>{state.tasks=state.tasks.filter(v=>v.id!==id);});
    return {deleted:true};
  } finally { taskMutations.delete(id); }
}
export async function getVerification() {
  const state=await getState(); const {platforms}=await listPlatforms();
  return {at:now(),platforms:platforms.map(p=>({id:p.id,name:p.name,readyAccounts:state.accounts.filter(a=>a.platform===p.id&&publicAccount(a).ready).length,tasks:p.tasks})),note:'命令注册与真实平台执行分开记录；没有执行证据不会标记实测通过。'};
}
export async function probeCapabilities() {
  const {platforms}=await listPlatforms();
  const examples={collect:{searchTerm:'猫',searchTime:'all',targetCount:1},publish:{text:'契约预检，不发送'},comment:{target:'contract-post',text:'契约预检，不发送'},reply:{target:'contract-post',text:'契约预检，不发送',commentId:'contract-comment'},message:{recipientId:'123456',text:'契约预检，不发送'}};
  const rows=[];
  for(const p of platforms) for(const kind of taskKinds) {
    const evidence=p.tasks[kind].lastExecution;
    const row={platform:p.id,kind,provider:p.tasks[kind].provider||'catbus',registered:p.tasks[kind].available,contractMapped:false,liveVerified:p.tasks[kind].liveVerified===true,liveStatus:evidence?.status==='succeeded'?'passed':evidence?.status==='partial'?'partial':evidence?.status==='failed'?'failed':'not_tested',lastExecutionAt:evidence?.at||null,lastExecutionProvider:evidence?.provider||null,fallback:p.tasks[kind].fallback||null};
    try {const payload={...examples[kind]};if(['comment','reply'].includes(kind))payload.target=p.id==='xiaohongshu'?'https://www.xiaohongshu.com/explore/0123456789abcdef01234567?xsec_token=contract-placeholder':'123456789';if(p.id==='xianyu'&&kind==='message')payload.itemId='987654';const task=normalizeTask({platform:p.id,kind,accountId:'probe-only',payload},platformIds);const plan=await buildCatbusAction(task);Object.assign(row,{provider:plan.provider,contractMapped:true,command:plan.resource+' '+plan.action});}
    catch(error){row.reason=cleanText(error.message);}
    rows.push(row);
  }
  return {at:now(),readOnly:true,rows,note:'只检查本机命令目录、参数帮助与统一契约，不登录、不采集、不发送。实时执行状态只来自本机已保存的真实执行证据。'};
}


export async function listComments() { const state=await getState();return {comments:state.comments||[]}; }
export async function collectComments({accountId,target,limit=20}={}) {
  if(typeof target!=='string'||!target.trim()||target.startsWith('-')||target.length>8192)throw Object.assign(new Error('请填写帖子 ID 或链接'),{code:'INVALID_TARGET'});
  limit=Number(limit);if(!Number.isInteger(limit)||limit<1||limit>100)throw Object.assign(new Error('评论读取条数需为 1–100'),{code:'INVALID_LIMIT'});
  if(activeAccounts.has(accountId))throw Object.assign(new Error('该账号还有操作在执行'),{code:'ACCOUNT_BUSY',statusCode:409});
  activeAccounts.add(accountId);let account;const started=Date.now();
  try {
    account=await assertAccountReady(accountId);
    const entry=commandEntry(await getCatalog(account.platform),'comment','list');
    if(entry?.status!=='implemented')throw Object.assign(new Error('此平台运行时未接入评论读取'),{code:'CAPABILITY_UNAVAILABLE'});
    const help=await commandHelp(account.platform,'comment','list');
    if(!help.includes('--limit '))throw Object.assign(new Error('此平台评论读取未声明数量限制'),{code:'FIELD_UNAVAILABLE'});
    const response=await catbusAction(account.platform,'comment','list',[target.trim(),'--limit',String(limit)],{account:account.qrAlias,timeout:180_000});
    const data=unwrap(response);const items=Array.isArray(data)?data:data?.items;
    if(!Array.isArray(items))throw new Error('无法识别评论列表响应');
    const comments=items.slice(0,limit).map(c=>({id:account.platform+':'+account.id+':'+c.id,platform:account.platform,accountId:account.id,target:target.trim(),commentId:String(c.id||''),rootCommentId:c.root_id?String(c.root_id):null,author:c.user?.name||c.author?.name||'未知用户',text:c.content||c.text||'',time:c.created_at||now(),collectedAt:now(),data:stripSecrets(c)})).filter(c=>c.commentId);
    await updateState(state=>{state.comments=[...comments,...(state.comments||[]).filter(old=>!comments.some(c=>c.id===old.id))].slice(0,1000);addLog(state,{platform:account.platform,accountId,action:'comments_collect',status:'success',summary:'评论读取完成',resultCount:comments.length,durationMs:Date.now()-started});});
    return{comments,count:comments.length};
  } catch(error) {await updateState(state=>addLog(state,{platform:account?.platform,accountId,action:'comments_collect',status:'failure',summary:error.message,durationMs:Date.now()-started}));throw error;}
  finally {activeAccounts.delete(accountId);}
}
