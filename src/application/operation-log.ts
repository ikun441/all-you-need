import { randomUUID } from "node:crypto";
import { chmodSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { platformIds, type PlatformId } from "../domain/types.js";

export type OperationStatus = "success" | "failure";

export const operationSummaries = {
  accountCreated: "本地账号会话已保存，尚未验证。",
  accountCreateFailed: "本地账号会话未保存。",
  accountDeleted: "本地账号会话已删除。",
  accountDeleteFailed: "本地账号会话未删除。",
  demoTaskCreated: "演示任务已记录；未调用平台接口。",
  demoTaskCreateFailed: "演示任务未创建。",
} as const;

export type OperationSummary = (typeof operationSummaries)[keyof typeof operationSummaries];

export interface OperationLogRecord {
  id: string;
  createdAt: string;
  action: string;
  platform?: PlatformId;
  accountId?: string;
  status: OperationStatus;
  summary: OperationSummary;
}

export interface OperationLogInput {
  action: string;
  platform?: PlatformId;
  accountId?: string;
  status: OperationStatus;
  summary: OperationSummary;
}

export interface OperationLogFilter {
  limit: number;
  platform?: PlatformId;
  status?: OperationStatus;
  accountId?: string;
}

const allowedActions = ["account.create", "account.delete", "task.create", "mcp.task.create"] as const;
const inputSchema = z.object({
  action: z.enum(allowedActions),
  platform: z.enum(platformIds).optional(),
  accountId: z.string().trim().min(1).max(100).optional(),
  status: z.enum(["success", "failure"]),
  summary: z.enum(Object.values(operationSummaries) as [OperationSummary, ...OperationSummary[]]),
});

function validateLimit(limit: number): number {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) {
    throw new RangeError("Operation log limit must be an integer between 1 and 200.");
  }
  return limit;
}

/** Local, metadata-only operation history. Summary text is restricted to fixed safe phrases. */
export class OperationLog {
  readonly db: DatabaseSync;

  constructor(dataDir = process.env.AYN_OPERATION_LOG_DATA_DIR ?? "./data") {
    const directory = resolve(dataDir);
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    chmodSync(directory, 0o700);
    const dbPath = resolve(directory, "operations.db");
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA secure_delete = ON; CREATE TABLE IF NOT EXISTS operation_logs (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, action TEXT NOT NULL, platform TEXT, account_id TEXT, status TEXT NOT NULL, summary TEXT NOT NULL); CREATE INDEX IF NOT EXISTS operation_logs_created_at_idx ON operation_logs(created_at DESC, id DESC); CREATE INDEX IF NOT EXISTS operation_logs_account_idx ON operation_logs(account_id, created_at DESC);");
    chmodSync(dbPath, 0o600);
  }

  append(input: OperationLogInput): OperationLogRecord {
    const parsed = inputSchema.safeParse(input);
    if (!parsed.success) throw new TypeError("Invalid operation log metadata.");
    const value = parsed.data;
    const record: OperationLogRecord = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      action: value.action,
      ...(value.platform ? { platform: value.platform } : {}),
      ...(value.accountId ? { accountId: value.accountId } : {}),
      status: value.status,
      summary: value.summary as OperationSummary,
    };
    this.db.prepare("INSERT INTO operation_logs(id, created_at, action, platform, account_id, status, summary) VALUES (@id, @createdAt, @action, @platform, @accountId, @status, @summary)").run({
      ...record,
      platform: record.platform ?? null,
      accountId: record.accountId ?? null,
    });
    return record;
  }

  list(filter: OperationLogFilter): OperationLogRecord[] {
    const limit = validateLimit(filter.limit);
    if (filter.platform && !platformIds.includes(filter.platform)) throw new TypeError("Unknown platform filter.");
    if (filter.status && filter.status !== "success" && filter.status !== "failure") throw new TypeError("Unknown status filter.");
    if (filter.accountId !== undefined && (filter.accountId.length > 100 || !filter.accountId.trim())) throw new TypeError("Invalid account ID filter.");

    const clauses: string[] = [];
    const params: Record<string, string | number> = { limit };
    if (filter.platform) { clauses.push("platform = @platform"); params.platform = filter.platform; }
    if (filter.status) { clauses.push("status = @status"); params.status = filter.status; }
    if (filter.accountId) { clauses.push("account_id = @accountId"); params.accountId = filter.accountId.trim(); }
    const where = clauses.length ? " WHERE " + clauses.join(" AND ") : "";
    const rows = this.db.prepare("SELECT id, created_at, action, platform, account_id, status, summary FROM operation_logs" + where + " ORDER BY created_at DESC, id DESC LIMIT @limit").all(params) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id),
      createdAt: String(row.created_at),
      action: String(row.action),
      ...(row.platform == null ? {} : { platform: String(row.platform) as PlatformId }),
      ...(row.account_id == null ? {} : { accountId: String(row.account_id) }),
      status: String(row.status) as OperationStatus,
      summary: String(row.summary) as OperationSummary,
    }));
  }

  close(): void {
    this.db.close();
  }
}
