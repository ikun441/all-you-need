import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdir, readdir, lstat, readFile, writeFile } from "node:fs/promises";
import { basename, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { dataDir } from "./storage.mjs";
import { listAccounts, listPlatforms, listTasks, listDependencies } from "./service.mjs";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const workspace = resolve(dataDir, "agent-workspace");
const maxUploadBytes = 8 * 1024 * 1024;
const maxOutputBytes = 2 * 1024 * 1024;
const activeConfirmations = new Map();
const commands = Object.freeze({
  "git-status": { title: "Git 工作区状态", binary: "git", args: ["status", "--short", "--branch"], timeout: 10_000 },
  "git-log": { title: "最近 5 条提交", binary: "git", args: ["log", "-5", "--oneline"], timeout: 10_000 },
  "npm-check": { title: "JavaScript 语法检查", binary: "npm", args: ["run", "check"], timeout: 60_000 },
  "npm-test": { title: "项目自动化测试", binary: "npm", args: ["test"], timeout: 180_000 },
  "node-version": { title: "Node.js 版本", binary: process.execPath, args: ["--version"], timeout: 5_000 },
});
const uploadExtensions = new Set([".txt", ".md", ".json", ".csv", ".tsv", ".log", ".pdf", ".png", ".jpg", ".jpeg", ".webp", ".zip"]);
const outputExtensions = new Set([".txt", ".md", ".json", ".csv"]);

function fail(message, code = "AGENT_INVALID_INPUT", statusCode = 400) { return Object.assign(new Error(message), { code, statusCode }); }
function safeName(value) {
  if (typeof value !== "string") throw fail("请提供文件名");
  if (value.includes("/") || value.includes("\\")) throw fail("文件名不能包含路径分隔符");
  const name = value.normalize("NFC").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "").slice(0, 120);
  if (!name || name === "." || name === ".." || basename(name) !== name) throw fail("文件名无效");
  return name;
}
function storedName(name) { return /^[a-f0-9]{24}__[^/\\]+$/u.test(name) && basename(name) === name; }
function extension(name) { const index = name.lastIndexOf("."); return index > 0 && index < name.length - 1 ? name.slice(index).toLowerCase() : ""; }
async function ensureWorkspace() { await mkdir(workspace, { recursive: true, mode: 0o700 }); }
function publicName(stored) { return stored.slice(26); }
function mimeType(name) { return ({ ".txt": "text/plain; charset=utf-8", ".md": "text/markdown; charset=utf-8", ".json": "application/json; charset=utf-8", ".csv": "text/csv; charset=utf-8", ".tsv": "text/tab-separated-values; charset=utf-8", ".log": "text/plain; charset=utf-8", ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".zip": "application/zip" })[extension(name)] || "application/octet-stream"; }

export async function listAgentFiles() {
  await ensureWorkspace();
  const entries = await readdir(workspace, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (!entry.isFile() || !storedName(entry.name)) continue;
    const info = await lstat(resolve(workspace, entry.name));
    if (info.isSymbolicLink()) continue;
    files.push({ id: entry.name, name: publicName(entry.name), size: info.size, updatedAt: info.mtime.toISOString(), contentType: mimeType(entry.name) });
  }
  files.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return { files, workspace: "本机隔离工作区", maxUploadBytes };
}

export async function saveAgentUpload({ filename, data }) {
  const name = safeName(filename);
  const ext = extension(name);
  if (!uploadExtensions.has(ext)) throw fail("此文件类型不在允许的上传清单中");
  if (!Buffer.isBuffer(data) || !data.length || data.length > maxUploadBytes) throw fail("文件必须非空且不超过 8 MB");
  await ensureWorkspace();
  const id = `${randomBytes(12).toString("hex")}__${name}`;
  await writeFile(resolve(workspace, id), data, { flag: "wx", mode: 0o600 });
  return { file: (await listAgentFiles()).files.find(file => file.id === id) };
}

export async function saveAgentOutput({ filename, content }) {
  const name = safeName(filename);
  const ext = extension(name);
  if (!outputExtensions.has(ext)) throw fail("输出文件仅支持 TXT、Markdown、JSON 与 CSV");
  if (typeof content !== "string") throw fail("输出内容必须为文本");
  const data = Buffer.from(content, "utf8");
  if (!data.length || data.length > maxOutputBytes) throw fail("输出文件必须非空且不超过 2 MB");
  await ensureWorkspace();
  const id = `${randomBytes(12).toString("hex")}__${name}`;
  await writeFile(resolve(workspace, id), data, { flag: "wx", mode: 0o600 });
  return { file: (await listAgentFiles()).files.find(file => file.id === id) };
}

export async function getAgentFile(id) {
  if (typeof id !== "string" || !storedName(id)) throw fail("文件不存在", "AGENT_FILE_NOT_FOUND", 404);
  await ensureWorkspace();
  const path = resolve(workspace, id);
  if (!path.startsWith(workspace + sep)) throw fail("文件路径无效", "AGENT_FILE_NOT_FOUND", 404);
  try { const info = await lstat(path); if (!info.isFile() || info.isSymbolicLink()) throw new Error(); return { name: publicName(id), contentType: mimeType(id), data: await readFile(path) }; }
  catch { throw fail("文件不存在", "AGENT_FILE_NOT_FOUND", 404); }
}

export async function agentHelp(prompt) {
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 4000) throw fail("请输入不超过 4,000 字的具体问题");
  const q = prompt.toLowerCase();
  if (/平台|能力|支持|接口|采集|评论|发布|分发|私信/.test(q)) {
    const { platforms = [] } = await listPlatforms();
    const lines = platforms.map(platform => {
      const available = Object.entries(platform.tasks || {}).filter(([, task]) => task.available).map(([kind]) => ({ collect: "采集", publish: "发布", comment: "发评论", reply: "回复评论", message: "会话消息" }[kind]));
      return `- ${platform.name}：${available.length ? available.join("、") : "当前没有可调用任务路由"}（${platform.runtime?.provider || "未接入"}）`;
    });
    return { message: `当前本机运行时的路由目录：\n${lines.join("\n")}\n\n路由存在只代表本机适配器和参数映射可用；真实账号请求仍需在“平台连接”查看证据，并按“任务与分发”逐项验收。`, mode: "local-system-guide" };
  }
  if (/账号|登录|扫码|cookie/.test(q)) {
    const { accounts = [] } = await listAccounts({});
    const ready = accounts.filter(account => account.ready).length;
    return { message: `账号管理当前有 ${accounts.length} 个账号元数据记录，其中 ${ready} 个已通过 Cookie 与扫码账号一致性校验。登录流程：选择平台，提交对应账号 Cookie 并校验，再扫码确认同一账号。凭证由 Catbus 保存，工作台只展示状态。`, mode: "local-system-guide" };
  }
  if (/任务|执行|分发/.test(q)) {
    const { tasks = [] } = await listTasks({});
    return { message: `本机有 ${tasks.length} 条已保存任务。系统提供采集、发布、发表评论、回复评论、会话消息五种类型。新建任务先做参数预检；平台读写只会在用户明确确认执行后发起，执行前还会再次校验账号。`, mode: "local-system-guide" };
  }
  if (/依赖|仓库|项目/.test(q)) {
    const result = await listDependencies();
    const deps = result.dependencies || [];
    return { message: `依赖管理页显示 ${deps.length} 个直接依赖。平台连接页列出上游参考，参考资料不等于已安装驱动；可在依赖管理中查看本地检测结果及版本。`, mode: "local-system-guide" };
  }
  return { message: "我是本机系统助手，可解释账号登录、平台能力、五类任务、依赖、MCP 和操作日志。当前没有连接外部生成式模型，因此不会编造系统状态或平台结果；请问一个与本工作台有关的具体问题。", mode: "local-system-guide" };
}

export async function prepareAgentCommand({ commandId }) {
  if (!Object.hasOwn(commands, commandId)) throw fail("该命令不在 Agent 允许清单中");
  const command = commands[commandId];
  const token = randomBytes(24).toString("hex");
  activeConfirmations.set(token, { commandId, expiresAt: Date.now() + 120_000 });
  for (const [key, value] of activeConfirmations) if (value.expiresAt < Date.now()) activeConfirmations.delete(key);
  return { token, title: command.title, command: `${command.binary} ${command.args.join(" ")}`, cwd: "项目根目录", expiresInSeconds: 120 };
}

function commandEnvironment() {
  const keys = ["PATH", "HOME", "USERPROFILE", "TMPDIR", "TEMP", "SystemRoot", "WINDIR"];
  return Object.fromEntries(keys.filter(key => process.env[key]).map(key => [key, process.env[key]]).concat([["CI", "1"], ["NO_COLOR", "1"]]));
}

export async function executeAgentCommand({ token, confirmed }) {
  if (confirmed !== true) throw fail("请先明确确认要运行的命令", "AGENT_CONFIRMATION_REQUIRED", 409);
  const pending = activeConfirmations.get(token);
  if (!pending || pending.expiresAt < Date.now()) { activeConfirmations.delete(token); throw fail("命令确认已过期，请重新准备", "AGENT_CONFIRMATION_EXPIRED", 409); }
  activeConfirmations.delete(token);
  if (!Object.hasOwn(commands, pending.commandId)) throw fail("该命令不在 Agent 允许清单中");
  const command = commands[pending.commandId];
  return await new Promise((resolveResult, reject) => {
    const child = spawn(command.binary, command.args, { cwd: projectRoot, env: commandEnvironment(), shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const stdout = []; const stderr = []; let total = 0; let timedOut = false;
    const collect = (target, chunk) => { if (total >= 32_000) return; const kept = chunk.subarray(0, 32_000 - total); target.push(kept); total += kept.length; };
    child.stdout.on("data", chunk => collect(stdout, chunk)); child.stderr.on("data", chunk => collect(stderr, chunk));
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGTERM"); }, command.timeout);
    child.on("error", () => { clearTimeout(timer); reject(fail("命令启动失败；请检查本机运行时", "AGENT_COMMAND_START_FAILED", 500)); });
    child.on("close", code => { clearTimeout(timer); resolveResult({ title: command.title, command: `${command.binary} ${command.args.join(" ")}`, exitCode: code ?? 1, timedOut, stdout: Buffer.concat(stdout).toString("utf8"), stderr: Buffer.concat(stderr).toString("utf8"), truncated: total >= 32_000 }); });
  });
}

export const agentCommandCatalog = Object.entries(commands).map(([id, command]) => ({ id, title: command.title, command: `${command.binary} ${command.args.join(" ")}` }));
