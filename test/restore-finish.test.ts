import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { exportedZip } from "./export-restore-fixtures.ts";
import { movedToFile } from "./file-store-fixtures.ts";
import { Instance } from "./instance.ts";
import { NO_AI_ADDRESS, paste, saveProvider } from "./library-fixtures.ts";
import { keepPassage, textHolding } from "./passage-fixtures.ts";
import { archiveFill } from "./restore-fixtures.ts";
import { restoredVersion } from "./restore-generation-fixtures.ts";
import { databaseNameOf } from "./session-fixtures.ts";

const PASSAGE = "quartz seam";

const SENT_PAGE = JSON.stringify({ markdown: "What the browser saw.", title: "Fetching" });

const NameSchema = z.object({ value: z.string() });

const ReasonSchema = z.object({
  id: z.number(),
  reason: z.string().nullable(),
  marker: z.string().nullable(),
});

describe("a finished Restore leaves a library that carries on where the Export stopped", () => {
  let source: Instance;
  let target: Instance;
  let fetching = 0;
  let digesting = 0;
  let marked = 0;
  let duringRestore = "";

  const openJob = (kind: "fetch" | "digest", itemId: number) => {
    source.database.exec(
      "insert into jobs (kind, item_id, address, state, attempts, stale_requeues, next_attempt_at) select ?1, id, iif(?1 = 'fetch', original_url, null), 'queued', 0, 0, ?2 from items where id = ?3",
      kind,
      Number.MAX_SAFE_INTEGER,
      itemId,
    );
  };

  beforeAll(async () => {
    source = await Instance.start();
    await source.setUp();
    fetching = await paste(source, "fetching", { title: "Fetching", topic: "Rocks" });
    digesting = await paste(source, "digesting", { title: "Digesting" });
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

    archiveFill(source, false);

    const zip = await exportedZip(source);

    target = await Instance.start({ fakeAiAddress: NO_AI_ADDRESS });
    await target.setUp();
    await saveProvider(target);
    archiveFill(target, true);
    target.database.exec("create table seen_names (value text)");
    target.database.exec(
      `create trigger seen_name after update of phase on restores when new.phase = 'finish' begin insert into seen_names select value from database_identity; end`,
    );
    await restoredVersion(target, zip);
    duringRestore =
      target.database.rows(NameSchema, "select value from seen_names").at(-1)?.value ?? "";
  });

  afterAll(async () => {
    await source.close();
    await target.close();
  });

  it("names the library anew, so that a page opened during the Restore cannot write into it", async () => {
    assert.notEqual(duringRestore, "");
    assert.notEqual(await databaseNameOf(target), duringRestore);
  });

  it("brings a table of one row back in place of the row that the new library held", () => {
    assert.equal(target.database.rowCount("reddit_settings", "archive_fill = 0"), 1);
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

  it("keeps a Highlight where it was when its text is too long to look through", async () => {
    const [before, after] = await Promise.all([source.detail(marked), target.detail(marked)]);

    assert.equal(after.highlights.items[0]?.status, "attached");
    assert.deepEqual(after.highlights.items, before.highlights.items);
  });
});
