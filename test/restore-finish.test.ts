import assert from "node:assert/strict";
import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import type { JobKind } from "../src/core/contract/job-contract.ts";
import { ProposalPageSchema } from "../src/core/contract/proposal-contract.ts";
import { RedditSettingsSchema } from "../src/core/contract/reddit-contract.ts";
import { generationPhase } from "../src/core/contract/restore-contract.ts";
import { propose } from "./accept-fixtures.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { movedToFile } from "./file-store-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { paste, saveProvider } from "./library-fixtures.ts";
import { keepPassage, textHolding } from "./lost-highlight-fixtures.ts";
import { archiveOff, restoredDone, startedRestore } from "./restore-fixtures.ts";
import { databaseNameOf } from "./session-fixtures.ts";

const PASSAGE = "quartz seam";

const SENT_PAGE = JSON.stringify({ markdown: "What the browser saw.", title: "Fetching" });

const NameSchema = z.object({ value: z.string() });

const QueuedSchema = z.object({ kind: z.string(), subjects: z.number() });

const ReasonSchema = z.object({
  id: z.number(),
  reason: z.string().nullable(),
  marker: z.string().nullable(),
});

describe("a finished Restore leaves a library that carries on where the Export stopped", () => {
  let source: Instance;
  let target: Instance;
  let folder: ReturnType<typeof mkdtempDisposableSync>;
  let fetching = 0;
  let digesting = 0;
  let marked = 0;
  let merge = 0;
  let done: Awaited<ReturnType<typeof restoredDone>>;
  let queued: ReadonlyArray<z.infer<typeof QueuedSchema>> = [];
  let duringRestore = "";

  const openJob = (kind: Extract<JobKind, "fetch" | "digest">, itemId: number) => {
    source.database.exec(
      "insert into jobs (kind, item_id, address, state, attempts, stale_requeues, next_attempt_at) select ?1, id, iif(?1 = 'fetch', original_url, null), 'queued', 0, 0, ?2 from items where id = ?3",
      kind,
      Number.MAX_SAFE_INTEGER,
      itemId,
    );
  };

  beforeAll(async () => {
    folder = mkdtempDisposableSync(`${tmpdir()}/threadsift-restored-`);
    source = await Instance.start();
    await source.setUp();
    fetching = await paste(source, "fetching", { title: "Fetching", topic: "Rocks" });
    digesting = await paste(source, "digesting", { title: "Digesting", tags: ["quarz", "quartz"] });
    merge = propose(source, ["quarz", "quartz"]);
    source.database.exec("update proposals set state = 'accepted' where id = ?", merge);
    marked = await paste(source, "marked", { title: "Marked", postText: textHolding(PASSAGE) });
    await keepPassage(source, marked, PASSAGE);
    await movedToFile(
      source,
      marked,
      `${textHolding(PASSAGE)}${"\n\nA long line.".repeat(80_000)}`,
    );
    openJob("fetch", fetching);
    source.database.exec(
      "insert into pending_pages (item_id, address, page) select id, original_url, ? from items where id = ?",
      SENT_PAGE,
      fetching,
    );
    openJob("digest", digesting);

    await archiveOff(source);

    const zip = await exportedZip(source);

    target = await Instance.start({ secretKey: SECRET_KEY });
    await target.setUp();
    await saveProvider(target);
    assert.equal(
      (await target.send("PUT", "/api/settings/obsidian", { mode: "folder", folder: folder.path }))
        .status,
      200,
    );
    target.database.exec("create table seen_names (value text)");
    target.database.exec(
      `create trigger seen_name after update of phase on restores when new.phase = '${generationPhase("finish")}' begin insert into seen_names select value from database_identity; end`,
    );
    await startedRestore(target, zip);
    done = await restoredDone(target);
    queued = target.database.rows(
      QueuedSchema,
      "select kind, count(*) as subjects from mirror_notes group by kind order by kind",
    );
    duringRestore =
      target.database.rows(NameSchema, "select value from seen_names").at(-1)?.value ?? "";
  });

  afterAll(async () => {
    await source.close();
    await target.close();
    folder.remove();
  });

  it("names the library anew, so that a page opened during the Restore cannot write into it", async () => {
    assert.notEqual(duringRestore, "");
    assert.notEqual(await databaseNameOf(target), duringRestore);
  });

  it("brings the Reddit setting back in place of the one the new library started with", async () => {
    assert.deepEqual(await target.read("GET", "/api/settings/reddit", RedditSettingsSchema), {
      archiveFill: false,
    });
  });

  it("opens a merge again that the Export caught half way", async () => {
    const { proposals } = await target.read("GET", "/api/proposals", ProposalPageSchema);

    assert.deepEqual(
      proposals.map(({ id, kind }) => [id, kind]),
      [[merge, "tag-merge"]],
    );
  });

  it("says of an Item that its fetch or its Digest was interrupted", () => {
    const rows = target.database.rows(
      ReasonSchema,
      "select id, reason, digest_marker as marker from items order by id",
    );

    assert.deepEqual(rows, [
      { id: fetching, reason: "gave-up", marker: null },
      { id: digesting, reason: null, marker: "interrupted" },
      { id: marked, reason: null, marker: null },
    ]);
  });

  it("still holds the page that the Extension sent and that no fetch had read", () => {
    assert.equal(
      target.database.rowCount("pending_pages", "item_id = ? and page = ?", fetching, SENT_PAGE),
      1,
    );
  });

  it("keeps a Highlight where it was, and counts it, when its text is too long to look through", async () => {
    const [before, after] = await Promise.all([source.detail(marked), target.detail(marked)]);

    assert.equal(done.keptHighlights, 1);
    assert.equal(after.highlights.items[0]?.status, "attached");
    assert.deepEqual(after.highlights.items, before.highlights.items);
  });

  it("queues every note of the restored library for the Vault mirror", () => {
    const held = target.database.rowCount("topics");

    assert.deepEqual(queued, [
      { kind: "index", subjects: 1 },
      { kind: "item", subjects: 3 },
      { kind: "log", subjects: 1 },
      { kind: "log-month", subjects: 1 },
      { kind: "topic", subjects: held },
    ]);
  });

  it("queues the overview of a Topic whose Items no overview covers", () => {
    assert.equal(
      target.database.rowCount("jobs", "kind = 'topic_overview'"),
      target.database.rowCount("topics"),
    );
  });
});
