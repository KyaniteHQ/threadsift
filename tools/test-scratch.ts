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

async function removeAbandonedScratch(root: string): Promise<void> {
  const cutoff = Date.now() - ABANDONED_SCRATCH_AGE_MS;
  const names = (await readdir(root)).filter((name) => name.startsWith(SCRATCH_PREFIX));
  await Promise.all(
    names
      .map(async (name) => {
        const path = join(root, name);
        const { mtimeMs } = await stat(path);
        if (mtimeMs < cutoff) await rm(path, { recursive: true, force: true });
      })
      .map((removal) =>
        removal.catch((error: unknown) => {
          console.warn(`An abandoned scratch folder was not removed: ${String(error)}`);
        }),
      ),
  );
}

async function newFolder(root: string): Promise<string> {
  await removeAbandonedScratch(root);
  // oxlint-disable-next-line threadsift/tool-cleanup -- Vitest runs the teardown on a signal, and a later run removes what is left in this root.
  return mkdtemp(join(root, SCRATCH_PREFIX));
}

async function scratchFolder(): Promise<string> {
  if (sharedMemoryFits()) {
    try {
      return await newFolder(SHARED_MEMORY);
    } catch (error) {
      console.warn(`No scratch folder in ${SHARED_MEMORY}: ${String(error)}`);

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
