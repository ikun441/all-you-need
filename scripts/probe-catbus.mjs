#!/usr/bin/env node
/**
 * Read-only probe for the installed Catbus CLI contract.
 * Runs only platform catalog and auth help commands, in an isolated temporary
 * CATBUS_HOME. It never attempts authentication or calls platform actions.
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const binary = process.env.CATBUS_BIN || join(projectRoot, "node_modules", ".bin", process.platform === "win32" ? "catbus.cmd" : "catbus");
const timeoutMs = 10_000;
const maxOutputBytes = 2_000_000;
const maxStderrBytes = 256_000;
const platforms = ["douyin", "xhs", "bilibili", "kuaishou", "weibo", "xianyu"];

function run(args, catbusHome) {
  return new Promise((resolveRun, rejectRun) => {
    const processGroup = process.platform !== "win32";
    const child = spawn(binary, args, {
      env: { ...process.env, CATBUS_HOME: catbusHome },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      detached: processGroup,
    });
    const stdout = [];
    const stderr = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let settled = false;
    let timedOut = false;
    let overflow = false;
    const signal = (name) => {
      if (!child.pid) return;
      try {
        if (processGroup) process.kill(-child.pid, name);
        else child.kill(name);
      } catch (error) {
        if (error.code !== "ESRCH") child.kill(name);
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      signal("SIGTERM");
      setTimeout(() => signal("SIGKILL"), 750).unref();
    }, timeoutMs);
    const collect = (target, chunk, kind) => {
      if (settled) return;
      const totalBytes = stdoutBytes + stderrBytes + chunk.length;
      if (totalBytes > maxOutputBytes || (kind === "stderr" && stderrBytes + chunk.length > maxStderrBytes)) {
        overflow = true;
        signal("SIGTERM");
        setTimeout(() => signal("SIGKILL"), 750).unref();
        return;
      }
      target.push(chunk);
      if (kind === "stdout") stdoutBytes += chunk.length;
      else stderrBytes += chunk.length;
    };
    child.stdout.on("data", (chunk) => collect(stdout, chunk, "stdout"));
    child.stderr.on("data", (chunk) => collect(stderr, chunk, "stderr"));
    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      rejectRun(error);
    });
    child.on("close", (code, exitSignal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveRun({
        code,
        exitSignal,
        timedOut,
        overflow,
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
      });
    });
  });
}

function parseCatalog(result, platform) {
  if (result.code !== 0) throw new Error("Catalog command failed for " + platform + ": exit " + result.code);
  let envelope;
  try {
    envelope = JSON.parse(result.stdout);
  } catch {
    throw new Error("Catalog response was not valid JSON for " + platform);
  }
  if (!envelope?.ok || !Array.isArray(envelope?.data?.commands)) {
    throw new Error("Catalog response did not match the expected contract for " + platform);
  }
  return envelope.data;
}

function parseLoginHelp(result, platform) {
  if (result.code !== 0) throw new Error("Login help command failed for " + platform + ": exit " + result.code);
  const methodLine = result.stdout.split(/\r?\n/).find((line) => line.includes("--method")) || "";
  const open = methodLine.indexOf("<");
  const close = methodLine.indexOf(">", open + 1);
  const methods = open >= 0 && close > open ? methodLine.slice(open + 1, close).split("|") : [];
  return {
    methods,
    acceptsCookie: result.stdout.includes("--cookie"),
    acceptsSmsPhoneAndCode: methods.includes("sms"),
    acceptsPasswordStdin: methods.includes("password"),
  };
}

async function main() {
  // Keep Catbus data isolated and avoid writing into the caller's normal home.
  const isolatedHome = await mkdtemp(join(tmpdir(), "all-you-need-catbus-probe-"));
  try {
    const results = [];
    for (const platform of platforms) {
      const catalogResult = await run(["platforms", platform, "--output", "json"], isolatedHome);
      if (catalogResult.timedOut || catalogResult.overflow) throw new Error("Catalog probe limit reached for " + platform);
      const catalog = parseCatalog(catalogResult, platform);
      const loginResult = await run([platform, "auth", "login", "--help"], isolatedHome);
      if (loginResult.timedOut || loginResult.overflow) throw new Error("Login help probe limit reached for " + platform);
      const login = parseLoginHelp(loginResult, platform);
      results.push({
        platform,
        name: catalog.name,
        comments: catalog.commands
          .filter((command) => command.endpoint === "web" && command.resource === "comment")
          .map(({ action, status, upstream, note }) => ({ action, status, upstream, note })),
        login,
      });
    }
    process.stdout.write(JSON.stringify({
      catbusVersion: "0.3.0",
      probeScope: ["platform catalog", "auth login --help"],
      results,
    }, null, 2) + "\n");
  } finally {
    await rm(isolatedHome, { recursive: true, force: true });
  }
}

main().catch((error) => {
  // Never echo process output, which could contain credentials in future CLI versions.
  process.stderr.write("Catbus probe failed: " + error.message.slice(0, 300) + "\n");
  process.exitCode = 1;
});
