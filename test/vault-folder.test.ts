import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

import { afterAll, beforeAll, describe, it } from "vitest";

import { VaultResultSchema, VaultViewSchema } from "../src/core/contract/vault-contract.ts";
import { Instance } from "./instance.ts";
import { paste, pasteInOrder, until } from "./library-fixtures.ts";
import { lines } from "./log-fixtures.ts";
import { nextSweep, nextSweepAt } from "./weekly-claim-fixtures.ts";

const SETTINGS = "/api/settings/obsidian";

const OWNER_NOTE = "A note the owner wrote at a path the mirror also uses.";

const SAVED_NOTE = "A Note that reaches the vault.";

const noteOf = (id: number) => `Threadsift/items/${String(id)}/note-${String(id)}.md`;

const swept = <Value>(
  what: string,
  instance: Instance,
  read: () => Value | Promise<Value>,
  isDone: (value: Value) => boolean,
) =>
  until(
    what,
    async () => {
      await nextSweep(instance);

      return read();
    },
    isDone,
  );

describe("the Folder Vault mirror writes the library under Threadsift in a mounted folder, and only files it wrote", () => {
  let instance: Instance;
  let vault: string;
  let scratch: ReturnType<typeof mkdtempDisposableSync>;
  let outside: ReturnType<typeof mkdtempDisposableSync>;
  let conflicted: number;
  let mirrored: number;

  const at = (path: string) => `${vault}/${path}`;
  const text = (path: string) => readFileSync(at(path), "utf8");
  const view = () => instance.read("GET", SETTINGS, VaultViewSchema);

  const conflicts = async () => {
    const seen = await view();

    assert.ok(seen.mode === "folder");

    return seen.conflicts;
  };

  beforeAll(async () => {
    scratch = mkdtempDisposableSync(`${tmpdir()}/threadsift-vault-`);
    vault = scratch.path;
    outside = mkdtempDisposableSync(`${tmpdir()}/threadsift-vault-outside-`);
    instance = await Instance.start();
    await instance.setUp();
    conflicted = await paste(instance, "conflicted", { title: "Conflicted", topic: "Reading" });
    const postText = "**a** ![b](https://pictures.test/c.png) costs $5 at 50% off!";
    mirrored = await paste(instance, "mirrored", { title: "Mirrored", postText });
  });

  afterAll(async () => {
    await instance.close();
    scratch.remove();
    outside.remove();
  });

  const retryAt = () =>
    instance.database.count(
      "select retry_at as n from mirror_notes where conflict_path is not null",
    );

  const conflictLines = async () =>
    (await lines(instance)).filter((line) => line.startsWith("vault-file-conflict"));

  const absent = (paths: ReadonlyArray<string>) => paths.filter((path) => !existsSync(at(path)));

  const connectedToFolder = async () => {
    mkdirSync(at(`Threadsift/items/${String(conflicted)}`), { recursive: true });
    writeFileSync(at(noteOf(conflicted)), OWNER_NOTE);
    writeFileSync(at("Owner.md"), "Outside the mirror folder.");
    writeFileSync(at("Threadsift/mine.md"), "Inside it, and not the mirror's.");

    const saved = await instance.read("PUT", SETTINGS, VaultResultSchema, {
      mode: "folder",
      folder: `${vault}/`,
    });

    assert.deepEqual(saved, {
      mode: "folder",
      folderAvailable: true,
      folder: vault,
      conflicts: [],
      token: "no-sealing-key",
    });
  };

  const mirroredLibrary = async () => {
    await swept(
      "the Item note and the Index are written",
      instance,
      () => absent([noteOf(mirrored), "Threadsift/Index.md"]),
      (paths) => paths.length === 0,
    );

    const note = text(noteOf(mirrored));
    const topicPage = /\[\[(Threadsift\/topics\/topic-\d+)\|Reading\]\]/u.exec(note)?.[1];

    assert.ok(topicPage !== undefined, "the note links its Topic page");

    const month = new Date().toISOString().slice(0, "2026-11".length);

    await swept(
      "the Topic page and the month Log are written",
      instance,
      () => absent([`${topicPage}.md`, `Threadsift/log/${month}.md`]),
      (paths) => paths.length === 0,
    );

    for (const line of [
      `id: ${String(mirrored)}`,
      'aliases: ["Mirrored"]',
      'url: "https://example.com/related/mirrored"',
      "## Summary",
      "A short summary.",
      "**a** [b](<https://pictures.test/c.png>) costs $5 at 50% off!",
    ]) {
      assert.ok(note.includes(line), line);
    }

    assert.ok(existsSync(at(`${topicPage}.md`)));
    assert.ok(text("Threadsift/Index.md").includes(`[[${topicPage}|Reading]]`));
  };

  const parkedConflict = async () => {
    await swept(
      "the mirror reports a Folder mode conflict",
      instance,
      view,
      (seen) => seen.mode === "folder" && seen.conflicts.length > 0,
    );

    assert.deepEqual(await conflicts(), [noteOf(conflicted)]);
    assert.equal(text(noteOf(conflicted)), OWNER_NOTE);
    assert.ok(existsSync(at(noteOf(mirrored))));

    const parkedUntil = retryAt();

    await nextSweepAt(instance, parkedUntil - 1);

    assert.equal(retryAt(), parkedUntil);
    assert.deepEqual(await conflicts(), [noteOf(conflicted)]);
    assert.deepEqual(await conflictLines(), [`vault-file-conflict | ${noteOf(conflicted)}`]);
  };

  const followedNote = async () => {
    const saved = await instance.send("PUT", `/api/items/${String(mirrored)}/note`, {
      body: SAVED_NOTE,
      revision: 0,
    });

    assert.equal(saved.status, 200);

    await swept(
      "the Item note holds the saved Note",
      instance,
      () => text(noteOf(mirrored)),
      (written) => written.includes(SAVED_NOTE),
    );
  };

  const removedItem = async () => {
    assert.equal((await instance.send("DELETE", `/api/items/${String(mirrored)}`)).status, 204);

    await swept(
      "the note of the deleted Item is gone",
      instance,
      () => existsSync(at(noteOf(mirrored))),
      (exists) => !exists,
    );

    assert.equal(existsSync(at(`Threadsift/items/${String(mirrored)}`)), false);
    assert.equal(text(noteOf(conflicted)), OWNER_NOTE);
    assert.equal(text("Owner.md"), "Outside the mirror folder.");
    assert.equal(text("Threadsift/mine.md"), "Inside it, and not the mirror's.");
  };

  const disconnected = async () => {
    assert.equal((await instance.read("DELETE", SETTINGS, VaultViewSchema)).mode, "none");
    assert.ok(existsSync(at("Threadsift/Index.md")));
    assert.ok(existsSync(at("Threadsift/log")));
  };

  it("mirrors every Item note, the Topic page, the Index and the Log into the saved folder, parks the path of a note the owner holds until its file is gone, follows library changes, and keeps its files on disconnect", async () => {
    await connectedToFolder();
    await mirroredLibrary();
    await parkedConflict();
    await followedNote();
    await removedItem();
    await disconnected();
  });
});

describe("a sweep of a Folder Vault", () => {
  it("writes the notes of a whole small library", async () => {
    using scratch = mkdtempDisposableSync(`${tmpdir()}/threadsift-vault-`);

    const instance = await Instance.start();

    try {
      await instance.setUp();
      const slugs = Array.from({ length: 14 }, (_, index) => `small-${String(index)}`);
      const saved = await pasteInOrder(
        instance,
        slugs.map((slug) => [slug, { title: slug, noDigest: true }] as const),
      );

      await instance.send("PUT", SETTINGS, { mode: "folder", folder: scratch.path });
      await nextSweep(instance);

      assert.deepEqual(
        saved.filter((id) => !existsSync(`${scratch.path}/${noteOf(id)}`)),
        [],
      );
    } finally {
      await instance.close();
    }
  });
});
