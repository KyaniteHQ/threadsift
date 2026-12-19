import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempDisposableSync,
  readFileSync,
  readdirSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

import { VAULT_FILE_BYTES } from "../src/core/contract/vault-contract.ts";
import { VaultFileConflict } from "../src/core/kernel/vault-target.ts";
import type { VaultChange } from "../src/core/kernel/vault-target.ts";
import { vaultFolder } from "../src/targets/node/vault-folder.ts";
import { heldFolderLease } from "./vault-lease-fixtures.ts";

const ITEM = { kind: "item", item: 1 } as const;

const NOTE = "Threadsift/items/1/note-1.md";

const RECEIPT = "Threadsift/.written/items/1/note-1.md";

const FIRST_VERSION = "fe4f02ad058b43f6ed467fdf65b935107529564b";

const note = (text: string | null, path = NOTE): VaultChange => {
  const base = { path, subject: ITEM, sequence: 1, version: null } as const;

  return text === null
    ? { ...base, kind: "delete" }
    : { ...base, kind: "put", bytes: new TextEncoder().encode(text) };
};

describe("Folder mode writes a mounted vault folder and owns only the files it wrote", () => {
  let root = "";
  let scratch: ReturnType<typeof mkdtempDisposableSync>;
  let vault = "";
  let outside = "";
  let lease: Awaited<ReturnType<typeof heldFolderLease>>;

  const target = (signal = new AbortController().signal) => vaultFolder(vault, signal);

  const write = (files: ReadonlyArray<VaultChange>) =>
    target().write({ files, current: lease.current });

  const inVault = (path: string) => join(vault, path);

  beforeEach(async () => {
    scratch = mkdtempDisposableSync(join(tmpdir(), "threadsift-vault-folder-"));
    root = scratch.path;
    vault = join(root, "vault");
    outside = join(root, "outside");
    mkdirSync(vault);
    mkdirSync(outside);
    lease = await heldFolderLease(vault);
  });

  afterEach(() => {
    lease[Symbol.dispose]();
    scratch.remove();
  });

  it("publishes a note at its path and keeps a hard-link receipt of it under .written", async () => {
    await write([note("first")]);

    assert.equal(readFileSync(inVault(NOTE), "utf8"), "first");
    assert.equal(statSync(inVault(NOTE)).ino, statSync(inVault(RECEIPT)).ino);
    assert.deepEqual(await target().subjects(), [ITEM]);
    assert.deepEqual(await target().files(ITEM), [
      { path: NOTE, held: { kind: "ours", version: FIRST_VERSION } },
    ]);
    assert.equal(await target().versionOf(new TextEncoder().encode("first")), FIRST_VERSION);
  });

  it("replaces a note it wrote and keeps one receipt for it", async () => {
    await write([note("first")]);
    await write([note("second")]);

    assert.equal(readFileSync(inVault(NOTE), "utf8"), "second");
    assert.equal(statSync(inVault(NOTE)).ino, statSync(inVault(RECEIPT)).ino);
    assert.deepEqual(readdirSync(inVault("Threadsift/.written/.staging")), []);
  });

  it("holds a note it wrote that has grown past the size limit as changed, without hashing it", async () => {
    await write([note("first")]);
    truncateSync(inVault(NOTE), VAULT_FILE_BYTES + 1);

    assert.deepEqual(await target().files(ITEM), [
      { path: NOTE, held: { kind: "ours", version: "" } },
    ]);
  });

  it("lists only the files it wrote", async () => {
    await write([note("mine")]);
    writeFileSync(inVault("Threadsift/items/1/owner.md"), "owner");

    assert.deepEqual(
      (await target().files(ITEM)).map(({ path }) => path),
      [NOTE],
    );
  });

  it("never deletes a file the owner put at the path", async () => {
    mkdirSync(inVault("Threadsift/items/1"), { recursive: true });
    writeFileSync(inVault(NOTE), "the owner's file");

    await write([note(null)]);

    assert.equal(readFileSync(inVault(NOTE), "utf8"), "the owner's file");
  });

  it("does not write through a symbolic link at the path", async () => {
    mkdirSync(inVault("Threadsift/items/1"), { recursive: true });
    symlinkSync(join(outside, "target.md"), inVault(NOTE));

    await assert.rejects(write([note("mine")]), VaultFileConflict);
    assert.deepEqual(readdirSync(outside), []);
  });

  it("does not follow a symbolic link that stands for the Threadsift folder", async () => {
    symlinkSync(outside, inVault("Threadsift"));

    await assert.rejects(write([note("mine")]), { reason: "folder-path" });
    assert.deepEqual(readdirSync(outside), []);
  });

  it("refuses a path outside Threadsift and a path that climbs out of it", async () => {
    await assert.rejects(write([note("mine", "Other/note.md")]), { reason: "folder-path" });
    await assert.rejects(write([note("mine", "Threadsift/items/../../escape.md")]), {
      reason: "folder-path",
    });
    assert.equal(existsSync(inVault("Other")), false);
    assert.equal(existsSync(inVault("escape.md")), false);
    assert.equal(existsSync(join(root, "escape.md")), false);
  });

  it("writes nothing once a Restore has fenced the lease the Folder write holds", async () => {
    await write([note("first")]);
    await lease.fence();

    await assert.rejects(write([note("second")]), {
      reason: "stale",
    });
    assert.equal(readFileSync(inVault(NOTE), "utf8"), "first");
  });

  it("stops when its signal is aborted", async () => {
    const stop = new AbortController();

    stop.abort();

    await assert.rejects(
      target(stop.signal).write({ files: [note("mine")], current: lease.current }),
      {
        name: "AbortError",
      },
    );
    assert.deepEqual(readdirSync(vault), []);
  });
});
