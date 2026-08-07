import { stateDir } from "@bunli/utils";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { APP_NAME } from "../session/session-store";

const LOCK_NAME = "member-credentials.lock";
const REAPER_NAME = "member-credentials.lock.reaper";
const LOCK_RETRY_MS = 50;
const LOCK_WAIT_MS = 10_000;
const LOCK_STALE_MS = 5 * 60_000;

type LockOwner = {
  pid: number;
  token: string;
  createdAt: number;
};

export async function withMemberCredentialLock<T>(task: () => Promise<T>): Promise<T> {
  const release = await acquireMemberCredentialLock();
  try {
    return await task();
  } finally {
    await release();
  }
}

async function acquireMemberCredentialLock(): Promise<() => Promise<void>> {
  const parent = stateDir(APP_NAME);
  const lockPath = join(parent, LOCK_NAME);
  const token = randomUUID();
  const owner: LockOwner = { pid: process.pid, token, createdAt: Date.now() };
  const deadline = Date.now() + LOCK_WAIT_MS;

  await mkdir(parent, { recursive: true, mode: 0o700 });

  while (true) {
    try {
      await mkdir(lockPath, { mode: 0o700 });
    } catch (error) {
      if (!hasErrorCode(error, "EEXIST")) throw error;
      if (await reclaimStaleLock(lockPath, token)) continue;
      if (Date.now() >= deadline) {
        throw new Error(
          "Timed out waiting for another wallet-cli process to finish initializing member credentials.",
          { cause: error },
        );
      }
      await delay(LOCK_RETRY_MS);
      continue;
    }

    try {
      await writeFile(join(lockPath, "owner.json"), JSON.stringify(owner), {
        encoding: "utf8",
        mode: 0o600,
      });
    } catch (error) {
      await rm(lockPath, { recursive: true, force: true });
      throw error;
    }
    return () => releaseMemberCredentialLock(lockPath, token);
  }
}

async function reclaimStaleLock(lockPath: string, token: string): Promise<boolean> {
  const reaperPath = join(stateDir(APP_NAME), REAPER_NAME);
  const stalePath = `${lockPath}.stale-${token}`;
  try {
    await mkdir(reaperPath, { mode: 0o700 });
  } catch (error) {
    if (!hasErrorCode(error, "EEXIST")) throw error;
    return false;
  }

  try {
    if (!(await isLockStale(lockPath))) return false;
    try {
      await rename(lockPath, stalePath);
    } catch {
      return false;
    }
    await rm(stalePath, { recursive: true, force: true });
    return true;
  } finally {
    await rm(reaperPath, { recursive: true, force: true });
  }
}

async function isLockStale(lockPath: string): Promise<boolean> {
  const owner = await readLockOwner(lockPath);
  if (owner) {
    return !isProcessRunning(owner.pid);
  }
  try {
    return Date.now() - (await stat(lockPath)).mtimeMs > LOCK_STALE_MS;
  } catch {
    return true;
  }
}

async function releaseMemberCredentialLock(lockPath: string, token: string): Promise<void> {
  const owner = await readLockOwner(lockPath);
  if (owner?.token === token) {
    await rm(lockPath, { recursive: true, force: true });
  }
}

async function readLockOwner(lockPath: string): Promise<LockOwner | undefined> {
  try {
    const value: unknown = JSON.parse(await readFile(join(lockPath, "owner.json"), "utf8"));
    if (
      typeof value === "object" &&
      value !== null &&
      "pid" in value &&
      typeof value.pid === "number" &&
      "token" in value &&
      typeof value.token === "string" &&
      "createdAt" in value &&
      typeof value.createdAt === "number"
    ) {
      return { pid: value.pid, token: value.token, createdAt: value.createdAt };
    }
  } catch {
    return undefined;
  }
}

function isProcessRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return !hasErrorCode(error, "ESRCH");
  }
}

function hasErrorCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}
