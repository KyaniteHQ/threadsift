import assert from "node:assert/strict";
import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { it } from "vitest";

import { dataFileStore } from "../src/targets/node/file-store.ts";

it("lists stored files a page at a time, across Items, until none is left", async () => {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-files-"));

  const files = dataFileStore(folder.path);
  const keys = ["items/1/post-1-1.md", "items/1/post-2-1.md", "items/2/post-1-1.md"];

  await Promise.all(keys.map((key) => files.put(key, new TextEncoder().encode(key))));

  const first = await files.list("items/", null, 2);

  assert.deepEqual(first.keys, keys.slice(0, 2));
  assert.ok(first.cursor !== null);
  assert.deepEqual(await files.list("items/", first.cursor, 2), {
    keys: keys.slice(2),
    cursor: null,
  });
  assert.deepEqual(await files.list("items/", null, 3), { keys, cursor: null });
});

it("lists the files of every Item, whatever its number, when it goes on from the last file", async () => {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-files-"));

  const files = dataFileStore(folder.path);
  const keys = [1, 2, 9, 10, 11, 100].map((id) => `items/${String(id)}/post-1-1.md`);

  await Promise.all(keys.map((key) => files.put(key, new TextEncoder().encode(key))));

  const listed: Array<string> = [];
  let cursor: string | null = null;

  do {
    const page = await files.list("items/", cursor, 1);

    listed.push(...page.keys);
    ({ cursor } = page);
  } while (cursor !== null);

  assert.deepEqual(listed.toSorted(), keys.toSorted());
});
