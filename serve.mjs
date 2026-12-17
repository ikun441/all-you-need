import { createReadStream, watch } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { handleApiRequest } from "./server/http.mjs";
import { applyMcpHttpSettings } from "./server/mcp-http.mjs";
import { getMcpSettings, shutdownServices, recoverInterruptedWork } from "./server/service.mjs";

const root = resolve(fileURLToPath(new URL("./public/", import.meta.url)));
const port = Number(process.env.PORT || 3417);
const host = process.env.HOST || "127.0.0.1";
const mime = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon" };
const clients = new Set();

const server = createServer(async (request, response) => {
  if (await handleApiRequest(request, response)) return;
  const pathname = new URL(request.url || "/", "http://localhost").pathname;

  if (pathname === "/__dev/client.js") {
    response.writeHead(200, { "Content-Type": mime[".js"], "Cache-Control": "no-store" });
    response.end('const events = new EventSource("/__dev/events"); events.addEventListener("reload", () => location.reload());');
    return;
  }
  if (pathname === "/__dev/events") {
    response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    response.write("retry: 1000\n\n");
    clients.add(response);
    request.on("close", () => clients.delete(response));
    return;
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405).end("Method Not Allowed");
    return;
  }

  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { response.writeHead(400).end("Bad Request"); return; }
  const requested = resolve(root, `.${decoded === "/" ? "/index.html" : decoded}`);
  if (requested !== root && !requested.startsWith(root + sep)) { response.writeHead(403).end("Forbidden"); return; }

  try {
    const info = await stat(requested);
    if (!info.isFile()) throw new Error("Not a file");
    response.writeHead(200, { "Content-Type": mime[extname(requested)] || "application/octet-stream", "Cache-Control": "no-store" });
    if (request.method === "HEAD") response.end();
    else createReadStream(requested).pipe(response);
  } catch {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not Found");
  }
});

watch(root, { recursive: true }, () => {
  for (const client of clients) client.write("event: reload\ndata: changed\n\n");
});

await recoverInterruptedWork();
server.listen(port, host, async () => {
  try { await applyMcpHttpSettings(await getMcpSettings()); }
  catch (error) { console.error(`MCP HTTP listener unavailable: ${String(error.message).slice(0, 300)}`); }
  console.log(`all-you-need local service: http://${host}:${port}`);
});

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  const deadline = setTimeout(() => process.exit(1), 5000);
  deadline.unref();
  await shutdownServices();
  await applyMcpHttpSettings({ enabled: false });
  for (const client of clients) client.end();
  server.close(() => process.exit(0));
}
process.on("SIGTERM", () => void stop());
process.on("SIGINT", () => void stop());
