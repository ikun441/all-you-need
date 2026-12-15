import { createCipheriv, randomBytes, randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { platformIds, type PlatformId } from "../domain/types.js";

const accountInputSchema = z.object({
  platform: z.enum(platformIds),
  label: z.string().trim().min(1).max(100),
  sessionType: z.enum(["cookie", "storage_state"]),
  session: z.unknown(),
  note: z.string().trim().max(500).optional().default(""),
});

const storageStateSchema = z.object({
  cookies: z.array(z.object({
    name: z.string().min(1).max(256),
    value: z.string().max(16_384),
    domain: z.string().min(1).max(253),
    path: z.string().startsWith("/").max(2_048),
    expires: z.number().finite(),
    httpOnly: z.boolean(),
    secure: z.boolean(),
    sameSite: z.enum(["Strict", "Lax", "None"]),
    partitionKey: z.string().optional(),
  })).max(2_000),
  origins: z.array(z.object({
    origin: z.string().refine((value) => {
      try {
        const url = new URL(value);
        return ["http:", "https:"].includes(url.protocol) && url.origin === value;
      } catch {
        return false;
      }
    }),
    localStorage: z.array(z.object({ name: z.string(), value: z.string() })).max(2_000),
  })).max(100),
});

export class AccountValidationError extends Error {}

export interface AccountRecord {
  id: string;
  platform: PlatformId;
  label: string;
  note: string;
  sessionType: "cookie" | "storage_state";
  status: "unverified";
  createdAt: string;
  updatedAt: string;
}

function normalizeSession(type: AccountRecord["sessionType"], session: unknown): string {
  if (type === "cookie") {
    if (typeof session !== "string") throw new AccountValidationError("请填写 Cookie 字符串。");
    const cookie = session.trim().replace(/^cookie:\s*/i, "");
    if (!cookie || Buffer.byteLength(cookie) > 100_000 || /[\x00-\x1f\x7f]/.test(cookie)) {
      throw new AccountValidationError("Cookie 不能为空、超长或包含换行与控制字符。");
    }
    const parts = cookie.split(";").map((part) => part.trim()).filter(Boolean);
    if (!parts.length || parts.some((part) => {
      const separator = part.indexOf("=");
      return separator < 1 || !/^[!#$%&'*+\-.^_\x60|~0-9A-Za-z]+$/.test(part.slice(0, separator));
    })) throw new AccountValidationError("Cookie 格式应为 name=value; name2=value2。");
    return JSON.stringify({ cookie: parts.join("; ") });
  }

  let value = session;
  if (typeof value === "string") {
    if (Buffer.byteLength(value) > 100_000) throw new AccountValidationError("浏览器会话数据过大。");
    try { value = JSON.parse(value); } catch { throw new AccountValidationError("浏览器会话 JSON 无法解析。"); }
  }
  const parsed = storageStateSchema.safeParse(value);
  if (!parsed.success || (parsed.data.cookies.length === 0 && parsed.data.origins.length === 0)) {
    throw new AccountValidationError("请导入包含有效 cookies 和 origins 数组的 Playwright storageState JSON。");
  }
  const serialized = JSON.stringify(parsed.data);
  if (Buffer.byteLength(serialized) > 100_000) throw new AccountValidationError("浏览器会话数据过大。");
  return serialized;
}

/** Stores imported sessions only; saving a session does not verify a platform login. */
export class AccountStore {
  readonly db: DatabaseSync;
  private readonly key: Buffer;

  constructor(dataDir = process.env.AYN_ACCOUNT_DATA_DIR ?? "./data") {
    const directory = resolve(dataDir);
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    chmodSync(directory, 0o700);
    const keyPath = resolve(directory, "account-session.key");
    const dbPath = resolve(directory, "accounts.db");
    if (!existsSync(keyPath)) {
      if (existsSync(dbPath) && statSync(dbPath).size > 0) {
        throw new Error("Account encryption key is missing; restore the local key before using saved accounts.");
      }
      try { writeFileSync(keyPath, randomBytes(32), { flag: "wx", mode: 0o600 }); } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    }
    chmodSync(keyPath, 0o600);
    this.key = readFileSync(keyPath);
    if (this.key.length !== 32) throw new Error("Account encryption key is invalid.");
    if (!existsSync(dbPath)) {
      try { writeFileSync(dbPath, "", { flag: "wx", mode: 0o600 }); } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    }
    chmodSync(dbPath, 0o600);
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA secure_delete = ON; CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, platform TEXT NOT NULL, label TEXT NOT NULL, note TEXT NOT NULL, session_type TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, session_ciphertext TEXT NOT NULL, session_iv TEXT NOT NULL, session_tag TEXT NOT NULL);");
  }

  create(input: unknown): AccountRecord {
    const parsed = accountInputSchema.safeParse(input);
    if (!parsed.success) throw new AccountValidationError("请检查平台、账号名称、备注和会话类型。");
    const value = parsed.data;
    const secret = normalizeSession(value.sessionType, value.session);
    const now = new Date().toISOString();
    const record: AccountRecord = {
      id: randomUUID(), platform: value.platform, label: value.label, note: value.note,
      sessionType: value.sessionType, status: "unverified", createdAt: now, updatedAt: now,
    };
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    cipher.setAAD(Buffer.from(record.id + "|" + record.platform + "|" + record.sessionType));
    const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
    this.db.prepare("INSERT INTO accounts(id, platform, label, note, session_type, status, created_at, updated_at, session_ciphertext, session_iv, session_tag) VALUES (@id, @platform, @label, @note, @sessionType, @status, @createdAt, @updatedAt, @ciphertext, @iv, @tag)").run({
      ...record, ciphertext: ciphertext.toString("base64"), iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"),
    });
    return record;
  }

  list(): AccountRecord[] {
    const rows = this.db.prepare("SELECT id, platform, label, note, session_type, status, created_at, updated_at FROM accounts ORDER BY created_at DESC, id DESC").all() as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id), platform: String(row.platform) as PlatformId, label: String(row.label), note: String(row.note),
      sessionType: String(row.session_type) as AccountRecord["sessionType"], status: "unverified",
      createdAt: String(row.created_at), updatedAt: String(row.updated_at),
    }));
  }

  listAccounts(): AccountRecord[] {
    return this.list();
  }

  getAccount(id: string): AccountRecord | undefined {
    return this.list().find((account) => account.id === id);
  }

  count(): number {
    return (this.db.prepare("SELECT COUNT(*) AS count FROM accounts").get() as { count: number }).count;
  }

  delete(id: string): boolean {
    return this.db.prepare("DELETE FROM accounts WHERE id = ?").run(id).changes !== 0;
  }

  close(): void {
    this.db.close();
  }
}
