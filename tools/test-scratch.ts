import { existsSync, statfsSync } from "node:fs";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SHARED_MEMORY = "/dev/shm";
const TMPFS_MAGIC = 0x01_02_19_94;
const MIN_SHARED_MEMORY_BYTES = 1024 ** 3;
const SCRATCH_PREFIX = "threadsift-tests-";
const ABANDONED_SCRATCH_AGE_MS = 60 * 60 * 1000;

function sharedMemoryFits(): boolean {
  if (!existsSync(SHARED_MEMORY)) return false;
  const { type, bavail, bsize } = statfsSync(SHARED_MEMORY);
  return type === TMPFS_MAGIC && bavail * bsize >= MIN_SHARED_MEMORY_BYTES;
}

async function removeAbandonedScratch(): Promise<void> {
  const cutoff = Date.now() - ABANDONED_SCRATCH_AGE_MS;
  const names = (await readdir(SHARED_MEMORY)).filter((name) => name.startsWith(SCRATCH_PREFIX));
  await Promise.all(
    names
      .map(async (name) => {
        const path = join(SHARED_MEMORY, name);
        const { mtimeMs } = await stat(path);
        if (mtimeMs < cutoff) await rm(path, { recursive: true, force: true });
      })
      .map((removal) => removal.catch(() => {})),
  );
}

function newFolder(root: string): Promise<string> {
  // oxlint-disable-next-line threadsift/tool-cleanup -- Vitest runs the teardown on a signal, and a later run removes what is left.
  return mkdtemp(join(root, SCRATCH_PREFIX));
}

async function scratchFolder(): Promise<string> {
  if (sharedMemoryFits()) {
    try {
      await removeAbandonedScratch();
      return await newFolder(SHARED_MEMORY);
    } catch {
      return newFolder(tmpdir());
    }
  }
  return newFolder(tmpdir());
}

export default async function setup(): Promise<() => Promise<void>> {
  const folder = await scratchFolder();
  process.env["TMPDIR"] = folder;
  return () => rm(folder, { recursive: true, force: true });
}
