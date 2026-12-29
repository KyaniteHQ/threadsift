import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempDisposableSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { it } from "vitest";

import { dataFileStore } from "../src/targets/node/file-store.ts";

const OLD = "items/1/post-1-1.md";

const NEW = "items/1/post-2-1.md";

const WORDS = "The words that were stored before.";

const STORE = join(import.meta.dirname, "..", "src", "targets", "node", "file-store.ts");

const PUT_1_MIB = `
  const { open } = await import("node:fs/promises");
  const [, store, folder, key, end] = process.argv;
  const { dataFileStore } = await import(store);

  if (end === "killed") {
    const probe = await open(store);
    const files = Object.getPrototypeOf(probe);

    await probe.close();

    const { writeFile } = files;

    files.writeFile = function (bytes) {
      return writeFile.call(this, bytes).catch(() => process.kill(process.pid, "SIGKILL"));
    };
  }

  await dataFileStore(folder).put(key, new Uint8Array(1024 * 1024));
`;

const putPastLimit = (folder: string, key: string, end: "refused" | "killed") =>
  spawnSync(
    "bash",
    [
      "-c",
      'ulimit -f 64; exec "$@"',
      "put",
      process.execPath,
      "--input-type=module",
      "-e",
      PUT_1_MIB,
      STORE,
      folder,
      key,
      end,
    ],
    { encoding: "utf8" },
  );

async function storeWithOld(path: string) {
  const files = dataFileStore(path);

  await files.put(OLD, new TextEncoder().encode(WORDS));

  return files;
}

const namesIn = (path: string) => readdirSync(join(path, "files", "items", "1"));

it.for([OLD, NEW])(
  "a write of %s that the disk refuses half way leaves the files as they were",
  async (key) => {
    using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-files-"));

    const files = await storeWithOld(folder.path);

    assert.match(putPastLimit(folder.path, key, "refused").stderr, /EFBIG/u);
    assert.equal(await new Response(await files.get(OLD)).text(), WORDS);
    assert.deepEqual(namesIn(folder.path), ["post-1-1.md"]);
  },
);

it.for([OLD, NEW])(
  "a write of %s that a crash cuts half way keeps the stored file, and names what is left for the cleanup",
  async (key) => {
    using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-files-"));

    const files = await storeWithOld(folder.path);

    assert.equal(putPastLimit(folder.path, key, "killed").signal, "SIGKILL");
    assert.equal(await new Response(await files.get(OLD)).text(), WORDS);

    const { keys } = await files.list("items/", null, 10);
    const [left, ...stored] = keys;

    assert.match(left ?? "", /^items\/1\/\.tmp-/u);
    assert.deepEqual(stored, [OLD]);
  },
);
