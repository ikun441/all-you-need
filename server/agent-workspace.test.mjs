import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = await mkdtemp(join(tmpdir(), "ayn-agent-"));
process.env.ALL_YOU_NEED_DATA_DIR = join(root, "data");
const agent = await import("./agent-workspace.mjs");
const { handleApiRequest } = await import("./http.mjs");
test.after(async () => { await rm(root, { recursive: true, force: true }); });

test("Agent workspace stores bounded uploads and generated text privately", async () => {
  const upload = await agent.saveAgentUpload({ filename: "notes.md", data: Buffer.from("local notes") });
  assert.equal(upload.file.name, "notes.md");
  assert.equal((await agent.getAgentFile(upload.file.id)).data.toString(), "local notes");
  assert.equal((await stat(join(root, "data", "agent-workspace", upload.file.id))).mode & 0o777, 0o600);
  await assert.rejects(agent.saveAgentUpload({ filename: "../runtime.json", data: Buffer.from("no") }), /路径分隔符/);
  await assert.rejects(agent.saveAgentUpload({ filename: "payload.exe", data: Buffer.from("no") }), /文件类型/);
  await assert.rejects(agent.saveAgentOutput({ filename: "result.json", content: "" }), /非空/);
  const output = await agent.saveAgentOutput({ filename: "result.json", content: JSON.stringify({ ok: true }) });
  assert.equal((await agent.getAgentFile(output.file.id)).contentType, "application/json; charset=utf-8");
  assert.deepEqual((await agent.listAgentFiles()).files.map(file => file.name).sort(), ["notes.md", "result.json"]);
});

test("Agent terminal requires confirmation and runs only catalog commands", async () => {
  assert.ok(agent.agentCommandCatalog.some(command => command.id === "node-version"));
  await assert.rejects(agent.prepareAgentCommand({ commandId: "arbitrary-shell" }), /允许清单/);
  await assert.rejects(agent.prepareAgentCommand({ commandId: "constructor" }), /允许清单/);
  await assert.rejects(agent.prepareAgentCommand({ commandId: "__proto__" }), /允许清单/);
  const prepared = await agent.prepareAgentCommand({ commandId: "node-version" });
  await assert.rejects(agent.executeAgentCommand({ token: prepared.token, confirmed: false }), { code: "AGENT_CONFIRMATION_REQUIRED" });
  const result = await agent.executeAgentCommand({ token: prepared.token, confirmed: true });
  assert.equal(result.exitCode, 0);
  assert.match(result.stdout, /^v\d/);
});

function mockRequest(path, { method = "GET", headers = {}, body = Buffer.alloc(0), address = "127.0.0.1" } = {}) {
  return { url: path, method, headers: { host: "localhost", origin: "http://localhost", ...headers }, socket: { remoteAddress: address }, async *[Symbol.asyncIterator]() { if (body.length) yield body; } };
}
function mockResponse() {
  return { status: 0, headers: {}, body: null, writeHead(status, headers = {}) { this.status = status; this.headers = headers; }, end(body) { this.body = body; } };
}

test("Agent HTTP file routes require a loopback connection", async () => {
  const response = mockResponse();
  assert.equal(await handleApiRequest(mockRequest("/api/agent/files", { address: "192.168.1.9" }), response), true);
  assert.equal(response.status, 403);
  assert.equal(JSON.parse(response.body).error.code, "AGENT_LOOPBACK_ONLY");
});

test("HTTP writes reject a non-local Host even when Origin matches it", async () => {
  const response = mockResponse();
  await handleApiRequest(mockRequest("/api/tasks", { method: "POST", headers: { host: "attacker.example", origin: "http://attacker.example", "content-type": "application/json" }, body: Buffer.from("{}") }), response);
  assert.equal(response.status, 403);
  assert.equal(JSON.parse(response.body).error.code, "ORIGIN_REJECTED");
});

test("HTTP writes accept a matching IPv6 loopback Host", async () => {
  const response = mockResponse();
  await handleApiRequest(mockRequest("/api/tasks", { method: "POST", headers: { host: "[::1]:3417", origin: "http://[::1]:3417", "content-type": "application/json" }, address: "::1", body: Buffer.from("{}") }), response);
  assert.notEqual(JSON.parse(response.body).error?.code, "ORIGIN_REJECTED");
});

test("MCP settings are readable only from loopback", async () => {
  const response = mockResponse();
  await handleApiRequest(mockRequest("/api/mcp/settings", { headers: { host: "192.168.1.10", origin: "http://192.168.1.10" }, address: "192.168.1.20" }), response);
  assert.equal(response.status, 403);
  assert.equal(JSON.parse(response.body).error.code, "MCP_SETTINGS_LOOPBACK_ONLY");
  const writeResponse = mockResponse();
  await handleApiRequest(mockRequest("/api/mcp/settings", { method: "POST", headers: { host: "192.168.1.10", origin: "http://192.168.1.10", "content-type": "application/json" }, address: "192.168.1.20", body: Buffer.from("{}") }), writeResponse);
  assert.equal(writeResponse.status, 403);
  assert.equal(JSON.parse(writeResponse.body).error.code, "MCP_SETTINGS_LOOPBACK_ONLY");
});

test("Agent JSON routes reject non-object payloads without leaking an internal error", async () => {
  const response = mockResponse();
  await handleApiRequest(mockRequest("/api/agent/ask", { method: "POST", headers: { "content-type": "application/json" }, body: Buffer.from("null") }), response);
  assert.equal(response.status, 400);
  assert.equal(JSON.parse(response.body).error.message, "请求内容必须为 JSON 对象");
});

test("Agent upload endpoint accepts one bounded multipart file and serves it by opaque ID", async () => {
  const boundary = "ayn-test-boundary-83941";
  const content = Buffer.from("uploaded through multipart");
  const body = Buffer.concat([
    Buffer.from("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"upload.txt\"\r\nContent-Type: text/plain\r\n\r\n"),
    content,
    Buffer.from("\r\n--" + boundary + "--\r\n"),
  ]);
  const request = mockRequest("/api/agent/files", { method: "POST", headers: { "content-type": "multipart/form-data; boundary=" + boundary }, body });
  const response = mockResponse();
  await handleApiRequest(request, response);
  assert.equal(response.status, 201);
  const saved = JSON.parse(response.body).file;
  assert.equal(saved.name, "upload.txt");
  const downloadResponse = mockResponse();
  await handleApiRequest(mockRequest("/api/agent/files/" + encodeURIComponent(saved.id) + "/download"), downloadResponse);
  assert.equal(downloadResponse.status, 200);
  assert.equal(downloadResponse.body.toString(), "uploaded through multipart");

  let consumed = false;
  const oversized = mockRequest("/api/agent/files", {
    method: "POST",
    headers: { "content-type": "multipart/form-data; boundary=" + boundary, "content-length": String(8 * 1024 * 1024 + 64 * 1024 + 1) },
    body: Buffer.from("must not be consumed"),
  });
  oversized[Symbol.asyncIterator] = async function* () { consumed = true; yield Buffer.from("must not be consumed"); };
  const rejected = mockResponse();
  await handleApiRequest(oversized, rejected);
  assert.equal(rejected.status, 413);
  assert.equal(consumed, false);
  assert.match(JSON.parse(rejected.body).error.message, /过大/);
});
