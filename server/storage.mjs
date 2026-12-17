import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const dataDir = resolve(process.env.ALL_YOU_NEED_DATA_DIR || resolve(projectRoot, "data"));
export const storeFile = resolve(dataDir, "runtime.json");

const defaults = () => ({ schemaVersion: 1, accounts: [], tasks: [], logs: [], comments: [], verifications: [], mcp: null });
let statePromise;
let writeQueue = Promise.resolve();

export async function getState() {
  if (!statePromise) {
    statePromise = (async () => {
      await mkdir(dataDir, { recursive: true, mode: 0o700 });
      try {
        const parsed = JSON.parse(await readFile(storeFile, "utf8"));
        return { ...defaults(), ...parsed };
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        const fresh = defaults();
        await persist(fresh);
        return fresh;
      }
    })();
  }
  return statePromise;
}

async function persist(value) {
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  const temp = `${storeFile}.${process.pid}.${randomBytes(5).toString("hex")}.tmp`;
  await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  await rename(temp, storeFile);
}

export async function updateState(mutator) {
  const task = writeQueue.then(async () => {
    const current = await getState();
    const next = structuredClone(current);
    const result = await mutator(next);
    await persist(next);
    statePromise = Promise.resolve(next);
    return result;
  });
  writeQueue = task.catch(() => {});
  return task;
}
