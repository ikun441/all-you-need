import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { TaskInput, TaskRecord } from "../domain/types.js";

export class Store {
  readonly db: DatabaseSync;

  constructor(path = process.env.AYN_DB_PATH ?? "./data/all-you-need.db") {
    const dbPath = path === ":memory:" ? path : resolve(path);
    if (dbPath !== ":memory:") mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA journal_mode = WAL;\nCREATE TABLE IF NOT EXISTS tasks (\n id TEXT PRIMARY KEY, platform TEXT NOT NULL, account_id TEXT, kind TEXT NOT NULL,\n target TEXT, comment_id TEXT, text TEXT, title TEXT, status TEXT NOT NULL, mode TEXT NOT NULL,\n created_at TEXT NOT NULL, note TEXT NOT NULL\n);");
    const columns = this.db.prepare("PRAGMA table_info(tasks)").all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === "comment_id")) {
      this.db.exec("ALTER TABLE tasks ADD COLUMN comment_id TEXT");
    }
    if (!columns.some((column) => column.name === "account_id")) {
      this.db.exec("ALTER TABLE tasks ADD COLUMN account_id TEXT");
    }
  }

  createTask(input: TaskInput): TaskRecord {
    const record: TaskRecord = {
      id: randomUUID(),
      ...input,
      status: "dry_run",
      mode: "demo",
      createdAt: new Date().toISOString(),
      note: "演示任务已保存；没有调用真实平台接口。",
    };
    this.db.prepare("INSERT INTO tasks(id, platform, account_id, kind, target, comment_id, text, title, status, mode, created_at, note) VALUES (@id, @platform, @accountId, @kind, @target, @commentId, @text, @title, @status, @mode, @createdAt, @note)").run({
      ...record,
      accountId: record.accountId ?? null,
      target: record.target ?? null,
      commentId: record.commentId ?? null,
      text: record.text ?? null,
      title: record.title ?? null,
      createdAt: record.createdAt,
    });
    return record;
  }

  listTasks(limit = 30): TaskRecord[] {
    const rows = this.db.prepare("SELECT * FROM tasks ORDER BY created_at DESC LIMIT ?").all(limit) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id),
      platform: String(row.platform) as TaskRecord["platform"],
      accountId: row.account_id == null ? undefined : String(row.account_id),
      kind: String(row.kind) as TaskRecord["kind"],
      target: row.target == null ? undefined : String(row.target),
      commentId: row.comment_id == null ? undefined : String(row.comment_id),
      text: row.text == null ? undefined : String(row.text),
      title: row.title == null ? undefined : String(row.title),
      status: String(row.status) as TaskRecord["status"],
      mode: String(row.mode) as TaskRecord["mode"],
      createdAt: String(row.created_at),
      note: String(row.note),
    }));
  }

  countTasks(): number {
    const row = this.db.prepare("SELECT COUNT(*) AS count FROM tasks").get() as { count: number };
    return row.count;
  }

  close(): void {
    this.db.close();
  }
}
