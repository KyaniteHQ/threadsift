import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempDisposableSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, it } from "vitest";

import { VaultFileConflict } from "../src/core/kernel/vault-target.ts";
import type { VaultChange } from "../src/core/kernel/vault-target.ts";
import { vaultFolder } from "../src/targets/node/vault-folder.ts";
import { heldFolderLease } from "./vault-lease-fixtures.ts";

const ITEM = { kind: "item", item: 1 } as const;

const NOTE = "Threadsift/items/1/note-1.md";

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

  const heldKind = async () => (await target().files(ITEM)).map(({ held }) => held.kind);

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

  it("never overwrites or deletes a file the owner put in the place of a note it wrote", async () => {
    await write([note("mine")]);
    rmSync(inVault(NOTE));
    writeFileSync(inVault(NOTE), "the owner's file");

    await assert.rejects(write([note("second")]), VaultFileConflict);
    await write([note(null)]);

    assert.equal(readFileSync(inVault(NOTE), "utf8"), "the owner's file");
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

  it("stops before the next file when its claim is lost partway", async () => {
    const second = "Threadsift/items/2/note-2.md";
    const current = () => Promise.resolve(!existsSync(inVault(NOTE)));

    await assert.rejects(
      target().write({ files: [note("first"), note("second", second)], current }),
      { reason: "stale" },
    );
    assert.equal(existsSync(inVault(NOTE)), true);
    assert.equal(existsSync(inVault(second)), false);
  });

  it("knows its own published note beside the receipt of a write that was cut off", async () => {
    const receipts = inVault("Threadsift/.written/items/1");
    const receipt = join(receipts, "note-1.md");
    const pending = `${receipt}.pending`;

    await write([note("mine")]);
    assert.deepEqual(readdirSync(receipts), ["note-1.md"]);

    writeFileSync(pending, "not published yet");
    assert.deepEqual(await heldKind(), ["ours"]);

    renameSync(receipt, join(root, "kept"));
    renameSync(pending, receipt);
    renameSync(join(root, "kept"), pending);
    assert.deepEqual(await heldKind(), ["ours"]);
  });
});
