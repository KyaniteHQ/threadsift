import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, it } from "vitest";

import { VaultResultSchema } from "../src/core/contract/vault-contract.ts";
import { VAULT_TEXT } from "../src/core/contract/vault-text.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { paste, pasteInOrder } from "./library-fixtures.ts";
import { topicId } from "./topic-accept-fixtures.ts";
import { BRANCH, GithubRepository, REPOSITORY, TOKEN } from "./vault-github-fixtures.ts";
import { nextSweep } from "./weekly-claim-fixtures.ts";

const SETTINGS = "/api/settings/obsidian";
const GITHUB = { mode: "github", repository: REPOSITORY, branch: BRANCH, token: TOKEN };

const itemNote = (id: number) => `Threadsift/items/${String(id)}/note-${String(id)}.md`;
const topicNote = (id: number) => `Threadsift/topics/topic-${String(id)}.md`;

describe("one sweep of the Vault", () => {
  let instance: Instance;

  beforeEach(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterEach(() => instance.close());

  const connectedGithub = async () => {
    const github = new GithubRepository();

    github.serve(instance);
    assert.equal((await instance.send("PUT", SETTINGS, GITHUB)).status, 200);

    return github;
  };

  it("writes 4 Topic pages, links a title that ends in a bracket, and adds no heading for Known disagreements that a Topic does not have", async () => {
    const names = ["One", "Two", "Three", "Four"];

    await pasteInOrder(
      instance,
      names.map(
        (topic) => [topic.toLowerCase(), { title: `My ${topic} garden [OC]`, topic }] as const,
      ),
    );

    const github = await connectedGithub();

    await nextSweep(instance);

    const written = github.text();
    const pages = names.map((name) => written[topicNote(topicId(instance, name))] ?? "");

    assert.deepEqual(
      pages.map((page) => page.includes(`## ${VAULT_TEXT.itemsHeading}\n`)),
      [true, true, true, true],
    );
    assert.match(pages[0] ?? "", /\|My One garden \[OC\]\u2060\]\]\n/u);
    assert.ok(!pages.join("").includes(VAULT_TEXT.disagreementsHeading));
  });

  it("waits one minute after a refusal", async () => {
    await paste(instance, "refused", { title: "Refused" });

    const github = await connectedGithub();

    github.before = () => () => new Response(null, { status: 401 });
    await nextSweep(instance);

    assert.equal(
      instance.database.count("select next_attempt_at as n from vault_settings"),
      github.now + 60_000,
    );

    github.before = () => null;
    assert.equal((await instance.send("PUT", SETTINGS, GITHUB)).status, 200);
    await nextSweep(instance);
    assert.ok(github.commits.length > 0, "newly saved settings do not wait for the old refusal");
  });

  it("leaves the number of an Item that is not in the Topic out of the Topic page", async () => {
    const id = await paste(instance, "cited", { title: "Cited", topic: "Reading" });

    instance.database.exec(
      "insert into topic_pages (topic_id, overview, revision, built_from, updated_at) values (?, ?, 1, '{}', 0) on conflict (topic_id) do update set overview = excluded.overview",
      topicId(instance, "Reading"),
      `Both agree [${String(id)}] [999].`,
    );

    const github = await connectedGithub();

    await nextSweep(instance);

    const page = github.text()[topicNote(topicId(instance, "Reading"))] ?? "";

    assert.match(page, /Both agree \[\[[^\n]*\|Cited\]\] *\./u);
    assert.ok(!page.includes("999"), page);
  });

  it("makes no commit when a Note was changed and changed back", async () => {
    const id = await paste(instance, "restored", { title: "Restored" });
    const github = await connectedGithub();

    for (let sweeps = 0; sweeps < 5; sweeps += 1) await nextSweep(instance);
    assert.equal(instance.database.rowCount("mirror_notes"), 0);

    const { length } = github.commits;
    const note = `/api/items/${String(id)}/note`;

    assert.equal((await instance.send("PUT", note, { body: "Draft.", revision: 0 })).status, 200);
    assert.equal((await instance.send("PUT", note, { body: "", revision: 1 })).status, 200);
    assert.equal(instance.database.rowCount("mirror_notes"), 1);
    await nextSweep(instance);

    assert.equal(instance.database.rowCount("mirror_notes"), 0);
    assert.equal(github.commits.length, length);
  });

  it("lists more than 500 Topics in the Index, and the months of the Log newest first", async () => {
    instance.database.exec(
      "with recursive n(i) as (select 1 union all select i + 1 from n where i < 501) insert into topics (key, name) select 'many ' || i, 'Many ' || i from n",
    );
    instance.database.exec(
      "insert into log_entries (at, action, path) values (?, 'vault-file-skipped', 'Old.md'), (?, 'vault-file-skipped', 'Older.md')",
      Date.UTC(2026, 1, 3),
      Date.UTC(2025, 10, 3),
    );

    const github = await connectedGithub();

    await nextSweep(instance);
    await nextSweep(instance);

    const written = github.text();
    const index = written["Threadsift/Index.md"] ?? "";

    assert.equal(new Set(index.match(/\|Many \d+\]\]/gu)).size, 501);
    assert.deepEqual(
      (written["Threadsift/Log.md"] ?? "").match(/\d{4}-\d{2}(?=\]\])/gu)?.slice(-2),
      ["2026-02", "2025-11"],
    );
  });

  it("writes the other notes of a batch in the same sweep when the owner holds the path of one", async () => {
    using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-vault-"));

    const ids = await pasteInOrder(
      instance,
      ["first", "held", "last"].map((slug) => [slug, { title: slug, noDigest: true }] as const),
    );
    const [, held = 0] = ids;
    const at = (id: number) => join(folder.path, itemNote(id));

    mkdirSync(join(at(held), ".."), { recursive: true });
    writeFileSync(at(held), "The owner's file.");
    assert.equal(
      (await instance.send("PUT", SETTINGS, { mode: "folder", folder: folder.path })).status,
      200,
    );
    await nextSweep(instance);

    assert.deepEqual(
      ids.map((id) => existsSync(at(id))),
      [true, true, true],
    );

    using next = mkdtempDisposableSync(join(tmpdir(), "threadsift-vault-"));
    const conflictsIn = async (path: string) => {
      const saved = await instance.read("PUT", SETTINGS, VaultResultSchema, {
        mode: "folder",
        folder: path,
      });

      return "conflicts" in saved ? saved.conflicts : null;
    };

    assert.deepEqual(await conflictsIn(folder.path), [itemNote(held)]);
    assert.deepEqual(await conflictsIn(next.path), []);
  });

  it("writes the one other note of a batch in the same sweep when the owner holds the path of the first", async () => {
    using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-vault-"));

    const [held = 0, other = 0] = await pasteInOrder(
      instance,
      ["held", "other"].map((slug) => [slug, { title: slug, noDigest: true }] as const),
    );
    const at = (id: number) => join(folder.path, itemNote(id));

    mkdirSync(join(at(held), ".."), { recursive: true });
    writeFileSync(at(held), "The owner's words.");
    await instance.send("PUT", SETTINGS, { mode: "folder", folder: folder.path });
    for (let sweeps = 0; sweeps < 5; sweeps += 1) await nextSweep(instance);
    assert.equal(instance.database.rowCount("mirror_notes"), 1);

    for (const id of [held, other]) {
      const note = { body: "A new Note.", revision: 0 };

      assert.equal((await instance.send("PUT", `/api/items/${String(id)}/note`, note)).status, 200);
    }

    assert.equal(instance.database.rowCount("mirror_notes"), 2);
    await nextSweep(instance);

    assert.equal(readFileSync(at(held), "utf8"), "The owner's words.");
    assert.ok(readFileSync(at(other), "utf8").includes("A new Note."));
  });
});
