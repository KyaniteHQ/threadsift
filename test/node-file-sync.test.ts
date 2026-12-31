import assert from "node:assert/strict";
import { mkdtempDisposableSync, statSync } from "node:fs";
import { open } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, it, vi } from "vitest";
import { z } from "zod";

import { dataFileStore } from "../src/targets/node/file-store.ts";

interface Synced {
  sync: (this: FileHandle) => Promise<void>;
}

afterEach(() => {
  vi.restoreAllMocks();
});

async function syncedInodes(work: () => Promise<void>): Promise<ReadonlySet<number>> {
  const probe = await open(import.meta.filename);
  const prototype = z.custom<Synced>().parse(Object.getPrototypeOf(probe));
  const synced = new Set<number>();

  await probe.close();
  const { sync } = prototype;

  vi.spyOn(prototype, "sync").mockImplementation(async function (this: FileHandle) {
    await sync.call(this);
    synced.add((await this.stat()).ino);
  });
  await work();

  return synced;
}

it("answers a write once the file, its name and each new folder are on the disk", async () => {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-files-"));

  const files = dataFileStore(folder.path);
  const synced = await syncedInodes(() => files.put("items/1/post-1-1.md", new Uint8Array(3)));
  const written = ["", "files", "files/items", "files/items/1", "files/items/1/post-1-1.md"];

  assert.deepEqual(
    written.filter((path) => !synced.has(statSync(join(folder.path, path)).ino)),
    [],
  );
});
