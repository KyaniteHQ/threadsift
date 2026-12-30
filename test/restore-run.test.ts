import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { ItemListResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { restoreAnswerSchema } from "../src/core/contract/restore-contract.ts";
import {
  EXPORT_LIBRARY,
  NOTE_BODY,
  exportedZip,
  firstLongText,
  savedLibrary,
} from "./export-restore-fixtures.ts";
import type { SavedLibrary } from "./export-restore-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { paste, unrevised } from "./library-fixtures.ts";
import { restoreStatus, restoredDone, startedRestore } from "./restore-fixtures.ts";
import { LIBRARY_CHANGED, databaseNameOf, sentFromLibrary } from "./session-fixtures.ts";
import { entriesOf, manifestOf, recordLines } from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

const AnswerSchema = restoreAnswerSchema("finished", "not-resumable");

const OLD_DECISIONS = `
  begin;
  insert into tags (id, key, name) values (901, 'quay', 'Quay'), (902, 'quays', 'Quays');
  insert into topics (id, key, name) values (901, 'dock', 'Dock'), (902, 'docks', 'Docks');
  insert into proposals (id, kind, reason, state) values
    (1, 'tag-merge', 'Same.', 'accepted'), (2, 'topic-merge', 'Same.', 'open'), (3, 'overview-gap', null, 'rejected');
  insert into tag_merge_proposals (proposal_id, kind, from_tag_id, into_tag_id) values (1, 'tag-merge', 901, 902);
  insert into topic_merge_proposals (proposal_id, kind, from_topic_id, into_topic_id) values (2, 'topic-merge', 901, 902);
  insert into overview_gap_proposals (proposal_id, kind, topic_id) values (3, 'overview-gap', 901);
  insert into merge_runs (proposal_id, kind, cursor, moved, revision, failed_runs) values (1, 'tag-merge', 1, 1, 0, 0);
  insert into pins (kind, from_key, into_tag_id) values ('tag-merge', 'kade', 901);
  commit;
`;

const idsFound = async (instance: Instance, query: string) =>
  (await instance.read("GET", `/api/items${query}`, ItemListResponseSchema)).items
    .map(({ id }) => id)
    .toSorted((left, right) => left - right);

describe("a Restore of an Export that took several slices brings the library back under its own ids", () => {
  let source: Instance;
  let library: SavedLibrary;
  let zip: Uint8Array;
  let entries: Entries;
  let topId: number;

  beforeAll(async () => {
    source = await Instance.start();
    await source.setUp();
    library = await savedLibrary(source, EXPORT_LIBRARY);
    topId = Math.max(...library.ids);
    assert.equal((await source.send("DELETE", `/api/items/${String(topId)}`)).status, 204);
    assert.equal((await source.send("PATCH", "/api/settings/look", { theme: "dark" })).status, 204);
    source.database.script(OLD_DECISIONS);
    source.database.exec(
      "update items set reading_progress = 37 where id = ?",
      library.highlightedId,
    );
    source.database.exec(
      "update items set read_to_end = 1 where id = ?",
      firstLongText(library).id,
    );
    zip = await exportedZip(source);
    entries = await entriesOf(zip);
  });

  afterAll(() => source.close());

  describe("a Restore of the whole zip", () => {
    let target: Instance;
    let started: number;
    let done: Awaited<ReturnType<typeof restoredDone>>;
    let databaseBefore: string;

    beforeAll(async () => {
      target = await Instance.start({ secretKey: SECRET_KEY });
      await target.setUp();
      databaseBefore = await databaseNameOf(target);
      assert.equal(
        (await target.send("PATCH", "/api/settings/look", { theme: "sepia" })).status,
        204,
      );
      started = await startedRestore(target, zip);
      done = await restoredDone(target);
      assert.deepEqual(JSON.parse((await target.send("GET", "/api/settings/look")).body), {
        theme: "sepia",
      });
    });

    afterAll(() => target.close());

    it("ends done with each table's rows restored, no row dropped and each stored file put back", () => {
      const manifest = manifestOf(entries);

      assert.equal(done.id, started);

      const expected = Object.fromEntries(
        Object.entries(manifest.tables)
          .filter(([, { rows: counted }]) => counted > 0)
          .map(([table, { rows: counted }]) => [table, counted]),
      );

      assert.deepEqual(done.restored, expected);
      assert.ok(Object.values(done.dropped).every((dropped) => dropped === 0));
      assert.equal(
        target.database.rowCount("item_file_objects", "published = 1 and absent = 0"),
        library.longTexts.size - 1,
      );
      assert.equal(done.missingFiles, 0);
      assert.equal(recordLines(entries, "items").length, library.ids.length - 1);
    });

    it("gives every Item its id, text, Digest, Highlight and Note back, so the Reader shows what the source showed", async () => {
      const ids = library.ids.filter((id) => id !== topId);
      const [sourceItems, restoredItems] = await Promise.all([
        Promise.all(ids.map((id) => source.detail(id))),
        Promise.all(ids.map((id) => target.detail(id))),
      ]);

      assert.deepEqual(unrevised(restoredItems), unrevised(sourceItems));

      const marked = restoredItems.find(({ id }) => id === library.highlightedId);

      assert.equal(marked?.highlights.items.length, 1);
      assert.equal(marked?.note.body, NOTE_BODY);
      assert.deepEqual(
        restoredItems.filter(({ opened }) => opened).map(({ id }) => id),
        [library.highlightedId, firstLongText(library).id].toSorted((a, b) => a - b),
      );
    });

    it("puts the text stored beside an Item back, and lists the Items as the source does", async () => {
      const long = firstLongText(library);

      assert.equal((await target.detail(long.id)).postText, long.text);
      const page = await target.read("GET", "/api/items", ItemListResponseSchema);
      assert.equal(
        page.items.find(({ id }) => id === long.id)?.excerpt,
        "A long sentence that comes before the passage and fills the stored context. quartz seam A long sentence that comes after the passage and fills the stored context.",
      );
      const sourcePage = await source.read("GET", "/api/items", ItemListResponseSchema);
      assert.deepEqual(unrevised(page.items), unrevised(sourcePage.items));
    });

    it("rebuilds the search index from the restored text, file-backed text included", async () => {
      const restored = library.textedIds.filter((id) => id !== topId);

      assert.deepEqual(await idsFound(target, "?q=quartz"), restored);
      assert.deepEqual(
        await idsFound(target, "?q=beside"),
        [...library.longTexts.keys()].filter((id) => id !== topId),
      );
      assert.deepEqual(await idsFound(source, "?q=quartz"), restored);
    });

    it("starts with no work in flight and continues ids after the highest the source ever used", async () => {
      assert.deepEqual(
        await sentFromLibrary(target, databaseBefore, [
          "DELETE",
          "/api/items/" + String(library.highlightedId),
          null,
        ]),
        LIBRARY_CHANGED,
      );
      assert.equal(target.database.rowCount("jobs", "kind <> 'restore'"), 0);

      const [fromSource, fromTarget] = await Promise.all([
        paste(source, "after-restore", { title: "After the Restore" }),
        paste(target, "after-restore", { title: "After the Restore" }),
      ]);

      assert.equal(fromSource, topId + 1);
      assert.equal(fromTarget, fromSource);
    });

    it("refuses a Cancel once the library holds the restored Items, and a Resume of a Restore that did not give up", async () => {
      const cancel = await target.send("DELETE", `/api/restore/${String(started)}`);
      const resume = await target.send("POST", `/api/restore/${String(started)}/resume`);

      assert.deepEqual([cancel.status, resume.status], [409, 409]);
      assert.deepEqual(
        [cancel.body, resume.body].map((body) => AnswerSchema.parse(JSON.parse(body)).code),
        ["finished", "not-resumable"],
      );
      assert.equal((await restoreStatus(target)).state, "done");
    });
  });
});
