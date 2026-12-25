import assert from "node:assert/strict";
import { mkdtempDisposableSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, it } from "vitest";

import { VaultResultSchema } from "../src/core/contract/vault-contract.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import type { Json } from "./instance.ts";
import { pasteInOrder } from "./library-fixtures.ts";
import { BRANCH, GithubRepository, REPOSITORY, TOKEN } from "./vault-github-fixtures.ts";
import { nextSweep } from "./weekly-claim-fixtures.ts";

const SETTINGS = "/api/settings/obsidian";

const GITHUB = { mode: "github", repository: REPOSITORY, branch: BRANCH, token: TOKEN };

const SWEEPS_MAX = 12;

const FOLDER_RECORDS = "/.written";

const itemNote = (id: number) => `Threadsift/items/${String(id)}/note-${String(id)}.md`;

const GONE_ITEM = itemNote(999);
const FOREIGN = {
  "Owner.md": "Outside the mirror folder.",
  "Threadsift/mine.md": "Inside it, and not the mirror's.",
};

const usedUp = (resetAt: number) => ({
  "x-ratelimit-remaining": "0",
  "x-ratelimit-reset": String(resetAt),
});

const refusedRequest = (resetAt: number) =>
  Response.json({ message: "API rate limit exceeded" }, { status: 403, headers: usedUp(resetAt) });

const refusedQuery = (resetAt: number) =>
  Response.json(
    { errors: [{ type: "RATE_LIMITED", message: "API rate limit exceeded" }] },
    { headers: usedUp(resetAt) },
  );

const cut = () => {
  throw new Error("The connection was lost");
};

describe("the GitHub Vault mirror", () => {
  let instance: Instance;
  let github: GithubRepository;
  let ids: ReadonlyArray<number>;

  beforeEach(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    ids = await pasteInOrder(
      instance,
      ["one", "two", "three"].map((slug) => [slug, { title: `Title ${slug}` }] as const),
    );
    github = new GithubRepository();
    github.serve(instance);

    for (const [path, text] of Object.entries({ ...FOREIGN, [GONE_ITEM]: "Of a deleted Item." })) {
      github.files.set(path, Buffer.from(text));
    }
  });

  afterEach(() => instance.close());

  const connect = (vault: Json) => instance.read("PUT", SETTINGS, VaultResultSchema, vault);

  const waiting = () => instance.database.rowCount("mirror_notes");

  const waitsUntil = () =>
    instance.database.count("select next_attempt_at as n from vault_settings");

  const waitIsOver = () => {
    assert.ok(waitsUntil() > Date.now());
    instance.database.exec("update vault_settings set next_attempt_at = 0");
  };

  async function sweptUntilDone(left = SWEEPS_MAX): Promise<void> {
    assert.ok(left > 0, "the Vault holds every note");
    await nextSweep(instance);

    if (waiting() > 0) await sweptUntilDone(left - 1);
  }

  async function folderCopy(): Promise<Record<string, string>> {
    using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-vault-"));

    assert.ok("mode" in (await connect({ mode: "folder", folder: folder.path })));
    await sweptUntilDone();

    return Object.fromEntries(
      readdirSync(folder.path, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && !entry.parentPath.includes(FOLDER_RECORDS))
        .map((entry) => join(entry.parentPath, entry.name))
        .map((path) => [path.slice(folder.path.length + 1), readFileSync(path, "utf8")] as const),
    );
  }

  const mirrored = async () => ({ ...(await folderCopy()), ...FOREIGN });

  it("holds the files of a Folder Vault, follows a changed Note and a deleted Item, and leaves files it did not write", async () => {
    const expected = await mirrored();

    await connect(GITHUB);
    await sweptUntilDone();

    assert.ok(ids.every((id) => itemNote(id) in expected));
    assert.deepEqual(github.text(), expected);
    assert.equal(github.stale, 0);

    const [changed = 0, deleted = 0] = ids;
    const before = github.commits.length;

    const saved = await instance.send("PUT", `/api/items/${String(changed)}/note`, {
      body: "A Note that reaches the Vault.",
      revision: 0,
    });

    assert.equal(saved.status, 200);
    assert.equal((await instance.send("DELETE", `/api/items/${String(deleted)}`)).status, 204);
    await sweptUntilDone();

    const commits = github.commits.slice(before);

    assert.match(github.text()[itemNote(changed)] ?? "", /A Note that reaches the Vault\./u);
    assert.deepEqual(
      commits.flatMap((commit) => commit.deleted),
      [itemNote(deleted)],
    );
    assert.deepEqual(github.text(), await mirrored());
  });

  it("writes nothing while GitHub refuses, asks again only after the wait, and then writes every file", async () => {
    const expected = await mirrored();
    const limits = [refusedQuery, refusedRequest].map((answer, at) => ({
      answer,
      resetAt: Math.ceil(github.now / 1000) + (at + 1) * 900,
    }));

    await connect(GITHUB);

    const untouched = github.text();
    const notes = waiting();

    for (const { answer, resetAt } of limits) {
      github.before = (method) => (method === "POST" ? () => answer(resetAt) : null);
      await nextSweep(instance);

      const asked = github.requests;

      assert.equal(waitsUntil(), resetAt * 1000);
      await nextSweep(instance);
      assert.equal(github.requests, asked, "GitHub is left alone until the limit is over");
      waitIsOver();
    }

    const asked = github.requests;

    github.before = () => () => new Response(null, { status: 401 });
    await nextSweep(instance);
    assert.ok(github.requests > asked);
    assert.deepEqual(github.text(), untouched);
    assert.equal(github.commits.length, 0);
    assert.ok(waiting() >= notes);

    github.before = () => null;
    waitIsOver();
    await sweptUntilDone();
    assert.deepEqual(github.text(), expected);
  });

  it("goes on from the last commit when a sweep is cut off, also when the answer to a commit is lost", async () => {
    const expected = await mirrored();

    await connect(GITHUB);

    github.before = (method, commits) => (method === "POST" && commits === 1 ? cut : null);
    await nextSweep(instance);
    assert.equal(github.commits.length, 1);
    assert.ok(waiting() > 0);

    github.before = () => null;
    github.after = (method, commits) => (method === "POST" && commits === 2 ? cut : null);
    waitIsOver();
    await nextSweep(instance);
    assert.equal(github.commits.length, 2);
    assert.ok(waiting() > 0);

    github.after = () => null;
    waitIsOver();
    await sweptUntilDone();
    assert.deepEqual(github.text(), expected);

    const [first, second, ...later] = github.commits.map(({ put }) => put);
    const again = new Set(later.flat());

    assert.deepEqual(new Set(first), new Set(ids.map((id) => itemNote(id))));
    assert.ok(second !== undefined && second.length > 0);
    assert.deepEqual(
      [...(first ?? []), ...second].filter((path) => again.has(path)),
      [],
    );
  });

  it("keeps the commit of another writer that lands during a sweep, and writes on top of it", async () => {
    const expected = await mirrored();
    const theirs = "Threadsift/theirs.md";

    await connect(GITHUB);

    github.before = (method, commits) => {
      if (method === "POST" && commits === 1) github.files.set(theirs, Buffer.from("Theirs."));

      return null;
    };
    await nextSweep(instance);
    assert.equal(github.stale, 1);
    assert.ok(github.commits.length > 1, "the same sweep goes on");
    await sweptUntilDone();

    assert.deepEqual(github.text(), { ...expected, [theirs]: "Theirs." });
  });

  it("commits the notes of a whole small library at once", async () => {
    const slugs = Array.from({ length: 14 }, (_, index) => `small-${String(index)}`);
    const saved = await pasteInOrder(
      instance,
      slugs.map((slug) => [slug, { title: slug, noDigest: true }] as const),
    );

    await connect(GITHUB);
    await nextSweep(instance);

    const [first] = github.commits;
    const notes = [...ids, ...saved].map((id) => itemNote(id));

    assert.deepEqual(
      notes.filter((path) => first?.put.includes(path) !== true),
      [],
    );
  });
});
