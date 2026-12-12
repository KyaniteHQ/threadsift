import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const OWNER_KEY_FOLDER = "THREADSIFT_SMOKE_OWNER_KEY_FOLDER";

export default async function ownerKeyFolder(): Promise<() => Promise<void>> {
  const folder = await mkdtemp(join(tmpdir(), "threadsift-smoke-"));
  process.env[OWNER_KEY_FOLDER] = folder;
  return () => rm(folder, { recursive: true, force: true });
}
