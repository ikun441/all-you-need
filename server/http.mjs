import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import {
  listComments, collectComments, cancelAccountQr, createTask, deleteAccount, executeTask, getAccount, getMcpSettings,
  getAccountQrStatus, listAccounts, listDependencies, listLogs, listPlatforms, listTasks,
  qrImage, renameAccount, saveMcpSettings, stageCookie, startAccountQr, previewTask, getTask, getTaskResults, exportTaskResults, cancelTask, deleteTask, getVerification, probeCapabilities,
} from "./service.mjs";
import {mcpTools} from "./mcp-contract.mjs";
import {fileURLToPath} from "node:url";
import { applyMcpHttpSettings, currentMcpHttpStatus } from "./mcp-http.mjs";

const bodyLimit = 1_200_000;

function json(response, status, value) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  response.end(JSON.stringify(value));
}

async function readJson(request) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > bodyLimit) throw Object.assign(new Error("请求内容过大"), { statusCode: 413 });
    chunks.push(chunk);
  }
  if (!length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw Object.assign(new Error("请求 JSON 格式无效"), { statusCode: 400 }); }
}

function sameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    const url = new URL(origin);
    const host = request.headers.host;
    return Boolean(host && `${url.host}` === host);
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
  try {
    if (pathname === "/api/health" && request.method === "GET") { json(response, 200, { status: "ok", version: "0.0.1", runtime: "node", catbus: process.env.CATBUS_BIN || "PATH", now: new Date().toISOString() }); return true; }
    if (pathname === "/api/platforms" && request.method === "GET") { json(response, 200, await listPlatforms()); return true; }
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
    if (pathname === "/api/mcp/settings" && request.method === "GET") { json(response, 200, { ...await getMcpSettings(), runtime: currentMcpHttpStatus() }); return true; }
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
    json(response, error?.statusCode || (error?.code ? 400 : 500), authError(error));
    return true;
  }
}
