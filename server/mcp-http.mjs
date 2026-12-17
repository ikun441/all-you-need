import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { listComments, collectComments, createTask, executeTask, getAccount, listAccounts, listLogs, listPlatforms, listTasks, previewTask, getTask, getTaskResults, getVerification } from "./service.mjs";
import { mcpTools as tools } from "./mcp-contract.mjs";


function textResult(value) { return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }], structuredContent: value }; }
function paramsObject(value) { return value && typeof value === "object" && !Array.isArray(value) ? value : {}; }

async function callTool(name, input) {
  const args = paramsObject(input);
  switch (name) {
    case "list_comments": return textResult(await listComments());
    case "collect_comments": return textResult(await collectComments(args));
    case "list_platforms": return textResult(await listPlatforms());
    case "list_accounts": return textResult(await listAccounts({ platform: args.platform || "all", filter: args.status || "all" }));
    case "get_account": return textResult(await getAccount(String(args.accountId || "")));
    case "list_tasks": return textResult(await listTasks({ platform: args.platform || "all", kind: args.kind || "all", accountId: args.accountId || "all", limit: args.limit }));
    case "list_operation_logs": return textResult(await listLogs({ platform: args.platform || "all", accountId: args.accountId || "all", status: args.status || "all", limit: args.limit }));
    case "get_task": return textResult(await getTask(String(args.taskId || '')));
    case "get_task_results": return textResult(await getTaskResults(String(args.taskId || ''),{offset:args.offset??0,limit:args.limit??100}));
    case "get_verification": return textResult(await getVerification());
    case "preview_task": {
      const {platform,kind,accountId,executionInterval,...payload}=args;
      return textResult(await previewTask({platform,kind,accountId,executionInterval,payload}));
    }
    case "create_task": {
      const { platform, kind, accountId, executionInterval, ...payload } = args;
      return textResult(await createTask({ platform, kind, accountId, executionInterval, payload }));
    }
    case "execute_task":
      if (args.confirmed !== true) throw new Error("执行前必须明确确认 confirmed=true");
      return textResult(await executeTask(String(args.taskId || ""), { confirmed: true }));
    default: throw new Error(`未知 MCP 工具：${name}`);
  }
}

async function dispatch(message) {
  if (!message || message.jsonrpc !== "2.0" || typeof message.method !== "string") return { jsonrpc: "2.0", id: message?.id ?? null, error: { code: -32600, message: "Invalid Request" } };
  const id = message.id;
  if (message.id === undefined) return null;
  if (message.method === "initialize") return { jsonrpc: "2.0", id, result: { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "all-you-need", version: "0.0.1" }, instructions: "先查询本机能力；真实动作需要显式确认，且账号需同时通过 Catbus Cookie 与扫码校验。" } };
  if (message.method === "ping") return { jsonrpc: "2.0", id, result: {} };
  if (message.method === "tools/list") return { jsonrpc: "2.0", id, result: { tools } };
  if (message.method === "tools/call") {
    try { return { jsonrpc: "2.0", id, result: await callTool(message.params?.name, message.params?.arguments) }; }
    catch (error) { return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: String(error?.message || "工具执行失败").slice(0, 1400) }], isError: true } }; }
  }
  return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${message.method}` } };
}

async function readBody(request) {
  const chunks = []; let length = 0;
  for await (const chunk of request) { length += chunk.length; if (length > 1_200_000) throw Object.assign(new Error("请求体过大"), { status: 413 }); chunks.push(chunk); }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw Object.assign(new Error("JSON-RPC 请求格式无效"), { status: 400 }); }
}

function bearerEquals(expected, header) {
  const match = /^Bearer (.+)$/i.exec(String(header || ""));
  if (!match) return false;
  const left = Buffer.from(String(expected || "")); const right = Buffer.from(match[1]);
  return left.length === right.length && left.length > 0 && timingSafeEqual(left, right);
}

let server = null;
let activeSettings = null;
let state = { enabled: false, status: "stopped", bind: null, port: null, path: null, error: null };

function createMcpServer() {
  return createServer(async (request, response) => {
    const settings = activeSettings;
    const requestUrl = new URL(request.url || "/", `http://${request.headers.host || "127.0.0.1"}`);
    if (!settings || requestUrl.pathname !== settings.path) { response.writeHead(404).end(); return; }
    if (request.method !== "POST") { response.writeHead(405, { Allow: "POST" }).end("Method Not Allowed"); return; }
    if (!bearerEquals(settings.token, request.headers.authorization)) { response.writeHead(401, { "WWW-Authenticate": "Bearer" }).end("Unauthorized"); return; }
    if(request.headers.origin){let allowed=false;try{allowed=new URL(request.headers.origin).host===request.headers.host;}catch{}if(!allowed){response.writeHead(403).end('Forbidden Origin');return;}}
    if(!String(request.headers['content-type']||'').toLowerCase().includes('application/json')){response.writeHead(415).end('Expected application/json');return;}
    const accept = String(request.headers.accept || "application/json");
    if (!accept.includes("application/json") && !accept.includes("text/event-stream")) { response.writeHead(406).end("Unsupported Accept header"); return; }
    try {
      const message = await readBody(request);
      const result = await dispatch(message);
      response.writeHead(result == null ? 202 : 200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "MCP-Protocol-Version": "2025-03-26", "X-Content-Type-Options": "nosniff" });
      response.end(result == null ? "" : JSON.stringify(result));
    } catch (error) { response.writeHead(error?.status || 400, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })); }
  });
}

function listen(target, bind, port) {
  return new Promise((resolveListen, rejectListen) => {
    const onError = error => { target.off("listening", onListening); rejectListen(error); };
    const onListening = () => { target.off("error", onError); resolveListen(); };
    target.once("error", onError); target.once("listening", onListening); target.listen(port, bind);
  });
}

function close(target) { return new Promise(resolveClose => target ? target.close(() => resolveClose()) : resolveClose()); }

export function currentMcpHttpStatus() { return { ...state }; }

async function reconfigure(settings) {
  if (!settings?.enabled) {
    const old = server; server = null; activeSettings = null;
    await close(old);
    state = { enabled: false, status: "stopped", bind: settings?.bind || null, port: settings?.port || null, path: settings?.path || null, error: null };
    return state;
  }
  const sameSocket = server && state.bind === settings.bind && state.port === settings.port;
  if (sameSocket) {
    activeSettings = settings;
    state = { enabled: true, status: "running", bind: settings.bind, port: settings.port, path: settings.path, error: null };
    return state;
  }
  const candidate = createMcpServer();
  try { await listen(candidate, settings.bind, settings.port); }
  catch (error) { await close(candidate); state = { ...state, error: error.message }; throw error; }
  const previous = server;
  server = candidate; activeSettings = settings;
  state = { enabled: true, status: "running", bind: settings.bind, port: settings.port, path: settings.path, error: null };
  if (previous) await close(previous);
  return state;
}

let queue=Promise.resolve();
export function applyMcpHttpSettings(settings){const next=queue.then(()=>reconfigure(settings));queue=next.catch(()=>{});return next;}
