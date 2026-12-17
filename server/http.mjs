import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import {
  listComments, collectComments, cancelAccountQr, createTask, deleteAccount, executeTask, getAccount, getMcpSettings,
  getAccountQrStatus, listAccounts, listDependencies, listLogs, listPlatforms, listTasks,
  qrImage, renameAccount, saveMcpSettings, stageCookie, startAccountQr, previewTask, getTask, getTaskResults, exportTaskResults, cancelTask, deleteTask, getVerification, probeCapabilities,
} from "./service.mjs";
import {mcpTools} from "./mcp-contract.mjs";
import {fileURLToPath} from "node:url";
import { applyMcpHttpSettings, currentMcpHttpStatus } from "./mcp-http.mjs";
import { agentHelp, listAgentFiles, saveAgentUpload, saveAgentOutput, getAgentFile, prepareAgentCommand, executeAgentCommand, agentCommandCatalog } from "./agent-workspace.mjs";

const bodyLimit = 1_200_000;

function json(response, status, value) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  response.end(JSON.stringify(value));
}

async function readJson(request) {
  return readJsonWithLimit(request, bodyLimit);
}

async function readJsonWithLimit(request, limit) {
  const chunks = [];
  let length = 0;
  const contentLength = request.headers["content-length"];
  if (contentLength !== undefined) {
    if (!/^\d+$/u.test(String(contentLength))) throw Object.assign(new Error("请求长度无效"), { statusCode: 400 });
    if (Number(contentLength) > limit) throw Object.assign(new Error("请求内容过大"), { statusCode: 413 });
  }
  for await (const chunk of request) {
    length += chunk.length;
    if (length > limit) throw Object.assign(new Error("请求内容过大"), { statusCode: 413 });
    chunks.push(chunk);
  }
  if (!length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw Object.assign(new Error("请求 JSON 格式无效"), { statusCode: 400 }); }
}

function loopbackOnly(request) {
  const address = String(request.socket?.remoteAddress || request.connection?.remoteAddress || "").toLowerCase();
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

function agentError(message, statusCode = 400, code = "AGENT_INVALID_INPUT") { return Object.assign(new Error(message), { statusCode, code }); }
function agentObject(value) { if (!value || typeof value !== "object" || Array.isArray(value)) throw agentError("请求内容必须为 JSON 对象"); return value; }

async function readMultipartUpload(request) {
  const contentType = String(request.headers["content-type"] || "");
  const match = contentType.match(/^multipart\/form-data\s*;\s*boundary=(?:"([0-9A-Za-z'()+_,.\/:=?-]{1,200})"|([0-9A-Za-z'()+_,.\/:=?-]{1,200}))(?:\s*;|\s*$)/iu);
  if (!match) throw agentError("请使用 multipart/form-data 上传一个文件", 415, "AGENT_UPLOAD_TYPE_REQUIRED");
  const boundary = match[1] || match[2];
  const limit = 8 * 1024 * 1024 + 64 * 1024;
  const body = await readLimitedBody(request, limit);
  const opening = Buffer.from(`--${boundary}\r\n`);
  if (!body.subarray(0, opening.length).equals(opening)) throw agentError("上传表单格式无效");
  const headerEnd = body.indexOf(Buffer.from("\r\n\r\n"), opening.length);
  if (headerEnd < 0 || headerEnd - opening.length > 8192) throw agentError("上传表单头无效");
  const headers = body.subarray(opening.length, headerEnd).toString("utf8");
  const disposition = headers.split("\r\n").find(line => /^content-disposition:/iu.test(line));
  if (!disposition || !/^content-disposition:\s*form-data\s*;/iu.test(disposition)) throw agentError("上传表单字段无效");
  const fieldName = disposition.match(/(?:^|;)\s*name="([^"]*)"/iu)?.[1];
  const filename = disposition.match(/(?:^|;)\s*filename="((?:[^"\\]|\\.)*)"/iu)?.[1]?.replace(/\\([\\"])/gu, "$1");
  if (fieldName !== "file" || !filename) throw agentError("只接受一个名为 file 的文件字段");
  const partEnd = body.indexOf(Buffer.from(`\r\n--${boundary}--`), headerEnd + 4);
  if (partEnd < 0) throw agentError("上传文件结束标记无效");
  const ending = partEnd + Buffer.byteLength(`\r\n--${boundary}--`);
  const tail = body.subarray(ending).toString("ascii");
  if (tail !== "" && tail !== "\r\n") throw agentError("上传请求只能包含一个文件");
  const data = body.subarray(headerEnd + 4, partEnd);
  if (!data.length || data.length > 8 * 1024 * 1024) throw agentError("文件必须非空且不超过 8 MB");
  return { filename, data };
}

async function readLimitedBody(request, limit) {
  const chunks = [];
  let length = 0;
  const contentLength = request.headers["content-length"];
  if (contentLength !== undefined) {
    if (!/^\d+$/u.test(String(contentLength))) throw Object.assign(new Error("请求长度无效"), { statusCode: 400 });
    if (Number(contentLength) > limit) throw Object.assign(new Error("请求内容过大"), { statusCode: 413 });
  }
  for await (const chunk of request) {
    length += chunk.length;
    if (length > limit) throw Object.assign(new Error("请求内容过大"), { statusCode: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, length);
}

function sameOrigin(request) {
  if (!isAllowedHost(request.headers.host)) return false;
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    const url = new URL(origin);
    const host = request.headers.host;
    return Boolean(host && `${url.host}` === host);
  } catch { return false; }
}

function isAllowedHost(value) {
  try {
    const url = new URL("http://" + String(value || ""));
    const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/gu, "");
    return hostname === "localhost" || isIP(hostname) > 0;
  } catch { return false; }
}

function authEqual(expected, provided) {
  const a = Buffer.from(String(expected || ""));
  const b = Buffer.from(String(provided || ""));
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

function authError(error) {
  const message = String(error?.message || "请求失败").replace(/(cookie|set-cookie|authorization|token|password|secret)\s*[:=]\s*[^\s,;]+/gi, "$1=[已隐藏]").slice(0, 1400);
  return { error: { code: error?.code || "REQUEST_FAILED", message } };
}

export async function handleApiRequest(request, response) {
  let pathname;
  let url;
  try { url = new URL(request.url || "/", `http://${request.headers.host || "127.0.0.1"}`); pathname = decodeURIComponent(url.pathname); }
  catch { json(response, 400, { error: { code: "BAD_URL", message: "请求路径无效" } }); return true; }
  if (!pathname.startsWith("/api/")) return false;
  if (!sameOrigin(request) && request.method !== "GET") { json(response, 403, { error: { code: "ORIGIN_REJECTED", message: "拒绝跨来源写入" } }); return true; }
  if (pathname.startsWith("/api/agent/") && !loopbackOnly(request)) { json(response, 403, { error: { code: "AGENT_LOOPBACK_ONLY", message: "Agent 文件与终端功能仅允许本机连接" } }); return true; }
  try {
    if (pathname === "/api/health" && request.method === "GET") { json(response, 200, { status: "ok", version: "0.0.1", runtime: "node", catbus: process.env.CATBUS_BIN || "PATH", now: new Date().toISOString() }); return true; }
    if (pathname === "/api/platforms" && request.method === "GET") { json(response, 200, await listPlatforms()); return true; }
    if (pathname === "/api/agent/commands" && request.method === "GET") { json(response, 200, { commands: agentCommandCatalog }); return true; }
    if (pathname === "/api/agent/files" && request.method === "GET") { json(response, 200, await listAgentFiles()); return true; }
    if (pathname === "/api/agent/files" && request.method === "POST") { const upload = await readMultipartUpload(request); json(response, 201, await saveAgentUpload(upload)); return true; }
    if (pathname === "/api/agent/files/output" && request.method === "POST") { json(response, 201, await saveAgentOutput(agentObject(await readJsonWithLimit(request, 2_100_000)))); return true; }
    if (pathname === "/api/agent/ask" && request.method === "POST") { const body = agentObject(await readJson(request)); json(response, 200, await agentHelp(body.prompt)); return true; }
    if (pathname === "/api/agent/terminal/prepare" && request.method === "POST") { json(response, 200, await prepareAgentCommand(agentObject(await readJson(request)))); return true; }
    if (pathname === "/api/agent/terminal/execute" && request.method === "POST") { json(response, 200, await executeAgentCommand(agentObject(await readJson(request)))); return true; }
    const agentDownload = pathname.match(/^\/api\/agent\/files\/([a-f0-9]{24}__[^/]+)\/download$/u);
    if (agentDownload && request.method === "GET") {
      const file = await getAgentFile(agentDownload[1]);
      const encodedName = encodeURIComponent(file.name).replace(/[!'()*]/gu, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
      response.writeHead(200, { "Content-Type": file.contentType, "Content-Length": file.data.length, "Content-Disposition": `attachment; filename="download"; filename*=UTF-8''${encodedName}`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }); response.end(file.data); return true;
    }
    if (pathname === "/api/accounts" && request.method === "GET") { json(response, 200, await listAccounts({ platform: url.searchParams.get("platform") || "all", filter: url.searchParams.get("status") || "all" })); return true; }
    if (pathname === "/api/accounts/cookie-stage" && request.method === "POST") { json(response, 201, await stageCookie(await readJson(request))); return true; }
    if (pathname === "/api/tasks" && request.method === "GET") { json(response, 200, await listTasks(Object.fromEntries(url.searchParams))); return true; }
    if (pathname === "/api/tasks/preview" && request.method === "POST") { json(response, 200, await previewTask(await readJson(request))); return true; }
    if (pathname === "/api/tasks" && request.method === "POST") { json(response, 201, await createTask(await readJson(request))); return true; }
    if (pathname === "/api/comments" && request.method === "GET") {json(response,200,await listComments());return true;}
    if (pathname === "/api/comments/collect" && request.method === "POST") {json(response,200,await collectComments(await readJson(request)));return true;}
    if (pathname === "/api/logs" && request.method === "GET") { json(response, 200, await listLogs(Object.fromEntries(url.searchParams))); return true; }
    if (pathname === "/api/dependencies" && request.method === "GET") { json(response, 200, await listDependencies()); return true; }
    if (pathname === "/api/mcp/tools" && request.method === "GET") {json(response,200,{tools:mcpTools,stdio:{command:process.execPath,args:[fileURLToPath(new URL("../src/mcp/server.mjs",import.meta.url))]}});return true;}
    if (pathname === "/api/mcp/settings" && ["GET", "POST"].includes(request.method) && !loopbackOnly(request)) { json(response, 403, { error: { code: "MCP_SETTINGS_LOOPBACK_ONLY", message: "MCP 设置仅允许本机管理" } }); return true; }
    if (pathname === "/api/mcp/settings" && request.method === "GET") {
      json(response, 200, { ...await getMcpSettings(), runtime: currentMcpHttpStatus() }); return true;
    }
    if (pathname === "/api/mcp/settings" && request.method === "POST") {
      const body = await readJson(request);
      const previous = await getMcpSettings();
      const next = await saveMcpSettings(body);
      try { await applyMcpHttpSettings(next); }
      catch (error) {
        await saveMcpSettings(previous);
        try { await applyMcpHttpSettings(previous); } catch { /* Keep the original error. */ }
        throw Object.assign(new Error(`MCP 监听失败：${error.message}`), { statusCode: 409, code: "MCP_BIND_FAILED" });
      }
      json(response, 200, { ...next, runtime: currentMcpHttpStatus() }); return true;
    }

    if(pathname === '/api/verification' && request.method === 'GET') { json(response,200,await getVerification());return true; }
    if(pathname === '/api/verification/probe' && request.method === 'POST') { json(response,200,await probeCapabilities());return true; }
    const parts=pathname.split('/');
    if(parts[2]==='tasks' && parts[3] && parts.length <= 5) {
      const id=parts[3], action=parts[4];
      if(action==='results' && request.method==='GET') { json(response,200,await getTaskResults(id,Object.fromEntries(url.searchParams)));return true; }
      if(action==='export' && request.method==='GET') {const result=await exportTaskResults(id,url.searchParams.get('format')||'json');response.writeHead(200,{'Content-Type':result.contentType,'Content-Disposition':'attachment; filename="'+result.filename+'"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});response.end(result.body);return true;}
      if(action==='cancel' && request.method==='POST') {json(response,200,await cancelTask(id));return true;}
      if(!action && request.method==='GET') {json(response,200,await getTask(id));return true;}
      if(!action && request.method==='DELETE') {json(response,200,await deleteTask(id));return true;}
    }
    const accountQr = pathname.match(/^\/api\/accounts\/([^/]+)\/qr-login$/);
    const accountQrImage = pathname.match(/^\/api\/accounts\/([^/]+)\/qr\.png$/);
    const accountRoute = pathname.match(/^\/api\/accounts\/([^/]+)$/);
    const taskExecute = pathname.match(/^\/api\/tasks\/([^/]+)\/execute$/);
    if (accountQrImage && request.method === "GET") {
      const { data, contentType } = await qrImage(accountQrImage[1]);
      response.writeHead(200, { "Content-Type": contentType, "Cache-Control": "no-store, no-cache, must-revalidate", Pragma: "no-cache", "X-Content-Type-Options": "nosniff" }); response.end(data); return true;
    }
    if (accountQr && request.method === "POST") { json(response, 200, await startAccountQr(accountQr[1])); return true; }
    if (accountQr && request.method === "GET") { json(response, 200, await getAccountQrStatus(accountQr[1])); return true; }
    if (accountQr && request.method === "DELETE") { json(response, 200, await cancelAccountQr(accountQr[1])); return true; }
    if (accountRoute && request.method === "GET") { json(response, 200, await getAccount(accountRoute[1])); return true; }
    if (accountRoute && request.method === "PATCH") { json(response, 200, await renameAccount(accountRoute[1], (await readJson(request)).label)); return true; }
    if (accountRoute && request.method === "DELETE") { json(response, 200, await deleteAccount(accountRoute[1])); return true; }
    if (taskExecute && request.method === "POST") { json(response, 200, await executeTask(taskExecute[1], await readJson(request))); return true; }
    json(response, 404, { error: { code: "NOT_FOUND", message: "API 路由不存在" } });
    return true;
  } catch (error) {
    if ((error?.statusCode || 0) === 413) response.shouldKeepAlive = false;
    json(response, error?.statusCode || (error?.code ? 400 : 500), authError(error));
    return true;
  }
}
