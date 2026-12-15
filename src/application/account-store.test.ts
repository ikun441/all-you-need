import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AccountStore, AccountValidationError } from "./account-store.js";

function withStore(run: (store: AccountStore, directory: string) => void): void {
  const directory = mkdtempSync(join(tmpdir(), "ayn-accounts-"));
  const store = new AccountStore(directory);
  try { run(store, directory); } finally { store.close(); rmSync(directory, { recursive: true, force: true }); }
}

test("account metadata never includes imported secrets and files encrypt session values", () => {
  withStore((store, directory) => {
    const secret = "private-session-value-only-for-test";
    const created = store.create({ platform: "douyin", label: "测试账号", sessionType: "cookie", session: "sessionid=" + secret, note: "本地导入" });
    assert.equal(created.status, "unverified");
    assert.deepEqual(store.list(), [created]);
    assert.equal(store.count(), 1);
    assert.equal(JSON.stringify(store.list()).includes(secret), false);
    assert.equal("session" in created, false);
    for (const filename of readdirSync(directory)) {
      assert.equal(readFileSync(join(directory, filename)).includes(Buffer.from(secret)), false, filename + " exposed plaintext");
    }
    assert.equal(statSync(join(directory, "account-session.key")).mode & 0o777, 0o600);
    const encrypted = store.db.prepare("SELECT session_ciphertext, session_iv, session_tag FROM accounts").get() as Record<string, string>;
    assert.ok(encrypted.session_ciphertext);
    assert.ok(encrypted.session_iv);
    assert.ok(encrypted.session_tag);
  });
});

test("Playwright storage state is accepted and remains unverified", () => {
  withStore((store) => {
    const account = store.create({ platform: "xiaohongshu", label: "浏览器账号", sessionType: "storage_state", session: { cookies: [{ name: "session", value: "private-storage-value", domain: ".xiaohongshu.com", path: "/", expires: -1, httpOnly: true, secure: true, sameSite: "Lax" }], origins: [{ origin: "https://www.xiaohongshu.com", localStorage: [{ name: "token", value: "private-token-value" }] }] } });
    assert.equal(account.status, "unverified");
    assert.equal(account.sessionType, "storage_state");
    assert.equal(JSON.stringify(account).includes("private-"), false);
  });
});

test("invalid account and session inputs are rejected without exposing values", () => {
  withStore((store) => {
    const base = { platform: "weibo", label: "测试", sessionType: "cookie" };
    for (const input of [
      { ...base, platform: "unknown", session: "secret=value" },
      { ...base, label: "", session: "secret=value" },
      { ...base, session: "not-a-cookie-private" },
      { ...base, session: "session=secret\nX-Header=value" },
      { ...base, sessionType: "storage_state", session: "not-json-private" },
      { ...base, sessionType: "storage_state", session: { cookies: [], origins: [] } },
      { ...base, sessionType: "storage_state", session: { cookies: [{ name: "session", value: "secret" }], origins: [] } },
    ]) {
      assert.throws(() => store.create(input), AccountValidationError);
    }
    assert.equal(store.count(), 0);
  });
});

test("delete removes an account and reopening preserves encrypted metadata", () => {
  withStore((store, directory) => {
    const account = store.create({ platform: "bilibili", label: "测试 B 站", sessionType: "cookie", session: "SESSDATA=test-private-session" });
    const reopened = new AccountStore(directory);
    try {
      assert.deepEqual(reopened.list(), [account]);
      assert.equal(reopened.delete(account.id), true);
      assert.equal(reopened.delete(account.id), false);
      assert.equal(store.count(), 0);
    } finally { reopened.close(); }
  });
});
