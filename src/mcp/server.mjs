import readline from "node:readline";
import { mcpTools as tools, taskProperties } from "../../server/mcp-contract.mjs";

const apiBase = (process.env.ALL_YOU_NEED_API_URL || "http://127.0.0.1:3417").replace(/\/$/, "");
const serverInfo = { name: "all-you-need", version: "0.0.1" };
const secretKey = /cookie|token|secret|password|authorization|credential|sessiondata|storagestate/i;

function stripSecrets(value) {
  if (Array.isArray(value)) return value.map(stripSecrets);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !secretKey.test(key))
    .map(([key, item]) => [key, stripSecrets(item)]));
}

async function api(path, options = {}) {
  const response = await fetch(new URL(path, `${apiBase}/`), {
    signal: AbortSignal.timeout(360_000),
    ...options,
    headers: { accept: "application/json", ...(options.body ? { "content-type": "application/json" } : {}), ...options.headers },
  });
  const text = await response.text();
  let body;
  try { body = text ? JSON.parse(text) : null; } catch { body = { message: text.slice(0, 1000) }; }
  if (!response.ok) {
    const message = body?.error && typeof body.error.message === "string" ? body.error.message : body && typeof body.message === "string" ? body.message : `API request failed (${response.status})`;
    throw new Error(message);
  }
  return stripSecrets(body);
}



function textResult(value) {
  return { content: [{ type: "text", text: JSON.stringify(stripSecrets(value), null, 2) }], structuredContent: stripSecrets(value) };
}

function queryString(args) {
  const query = new URLSearchParams();
  for (const key of ["platform", "kind", "accountId", "status", "limit"]) {
    if (args[key] !== undefined && args[key] !== "") query.set(key, String(args[key]));
  }
  return query.size ? `?${query}` : "";
}

async function callTool(name, args) {
  switch (name) {
    case "list_comments": return textResult(await api("/api/comments"));
    case "collect_comments": return textResult(await api("/api/comments/collect",{method:"POST",body:JSON.stringify(args)}));
    case "list_platforms": return textResult(await api("/api/platforms"));
    case "list_accounts": return textResult(await api(`/api/accounts${queryString(args)}`));
    case "get_account": return textResult(await api(`/api/accounts/${encodeURIComponent(args.accountId || "")}`));
    case "list_tasks": return textResult(await api(`/api/tasks${queryString(args)}`));
    case "list_operation_logs": return textResult(await api(`/api/logs${queryString(args)}`));
    case "get_task": return textResult(await api('/api/tasks/'+encodeURIComponent(args.taskId || '')));
    case "get_task_results": return textResult(await api('/api/tasks/'+encodeURIComponent(args.taskId || '')+'/results?'+new URLSearchParams({offset:String(args.offset??0),limit:String(args.limit??100)})));
    case "get_verification": return textResult(await api('/api/verification'));
    case "preview_task": {
      const {platform,kind,accountId,executionInterval,...payload}=args;
      return textResult(await api('/api/tasks/preview',{method:'POST',body:JSON.stringify({platform,kind,accountId,executionInterval,payload})}));
    }
    case "create_task": {
      const { platform, kind, accountId, executionInterval, ...payload } = args;
      return textResult(await api("/api/tasks", { method: "POST", body: JSON.stringify({ platform, kind, accountId, payload, executionInterval }) }));
    }
    case "execute_task": {
      if (args.confirmed !== true) throw new Error("执行任务前必须设置 confirmed=true。");
      return textResult(await api(`/api/tasks/${encodeURIComponent(args.taskId)}/execute`, { method: "POST", body: JSON.stringify({ confirmed: true }) }));
    }
    default: throw new Error(`Unknown tool: ${name}`);
  }
}

async function handle(message) {
  if (!message || typeof message !== "object" || Array.isArray(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") return send({jsonrpc:"2.0",id:null,error:{code:-32600,message:"Invalid Request"}});
  const { id, method, params = {} } = message;
  if (id === undefined) return;
  if (!method) return;
  if (method === "notifications/initialized" || method === "notifications/cancelled") return;
  if (method === "initialize") {
    return send({ jsonrpc: "2.0", id, result: { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo } });
  }
  if (method === "ping") return send({ jsonrpc: "2.0", id, result: {} });
  if (method === "tools/list") return send({ jsonrpc: "2.0", id, result: { tools } });
  if (method === "tools/call") {
    try {
      return send({ jsonrpc: "2.0", id, result: await callTool(params.name, params.arguments || {}) });
    } catch (error) {
      return send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: error instanceof Error ? error.message : "MCP tool failed" }], isError: true } });
    }
  }
  if (id !== undefined) send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
}

function send(message) { process.stdout.write(`${JSON.stringify(message)}\n`); }

const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity, terminal: false });
input.on("line", line => {
  if (!line.trim()) return;
  let message;
  try { message = JSON.parse(line); }
  catch { send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }); return; }
  void handle(message).catch(error => {
    if (message.id !== undefined) send({ jsonrpc: "2.0", id: message.id, error: { code: -32603, message: error instanceof Error ? error.message : "Internal error" } });
  });
});
