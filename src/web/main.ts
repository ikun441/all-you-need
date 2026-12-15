import express from "express";
import { platforms } from "../domain/platforms.js";
import { demoComments } from "../application/demo-data.js";
import { Store } from "../application/store.js";
import { TaskService } from "../application/task-service.js";
import { sourceProjects } from "../domain/sources.js";

const app = express();
const store = new Store();
const tasks = new TaskService(store);
const port = Number(process.env.PORT ?? 3417);

app.use(express.json({ limit: "128kb" }));
app.use(express.static("public"));
app.get("/api/v1/health", (_req, res) => res.json({ ok: true, version: "0.0.1", mode: "demo" }));
app.get("/api/v1/platforms", (_req, res) => res.json({ platforms }));
app.get("/api/v1/sources", (_req, res) => res.json({ sources: sourceProjects }));
app.get("/api/v1/comments", (_req, res) => res.json({ mode: "demo", comments: demoComments }));
app.get("/api/v1/tasks", (_req, res) => res.json({ tasks: store.listTasks() }));
app.get("/api/v1/overview", (_req, res) => res.json({
  mode: "demo",
  platformCount: platforms.length,
  connectedAccounts: 0,
  sourceRepos: sourceProjects.length,
  taskCount: store.countTasks(),
  openTasks: store.listTasks().filter((task) => task.status === "dry_run").length,
}));
app.post("/api/v1/tasks", (req, res) => {
  try {
    const task = tasks.create(req.body ?? {});
    res.status(201).json({ task });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "无法创建任务" });
  }
});
app.use("/api", (_req, res) => res.status(404).json({ error: "API 不存在；当前接口前缀为 /api/v1" }));

app.listen(port, "127.0.0.1", () => {
  console.error("all-you-need web ready at http://127.0.0.1:" + port + " (demo mode)");
});
