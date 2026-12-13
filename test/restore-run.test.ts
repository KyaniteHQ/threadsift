import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { ItemListResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { RESTORE_CHECK_BYTES, restoreAnswerSchema } from "../src/core/contract/restore-contract.ts";
import {
  EXPORT_LIBRARY,
  MARKED_PASSAGE,
  NOTE_BODY,
  exportedZip,
  firstLongText,
  savedLibrary,
} from "./export-restore-fixtures.ts";
import type { SavedLibrary } from "./export-restore-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { paste, saveProvider } from "./library-fixtures.ts";
import { restoreStatus, restoredDone, settledRestore, startedRestore } from "./restore-fixtures.ts";
import {
  LIBRARY_CHANGED,
  databaseNameOf,
  deletedWithToken,
  highlightOf,
  proposedMerges,
  resumedReplaced,
  sentFromLibrary,
  sentWithoutLibrary,
} from "./session-fixtures.ts";
import { dataStartOf, directoryOf, entriesOf, manifestOf, recordLines } from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

const AnswerSchema = restoreAnswerSchema("finished", "not-resumable");

const listed = (instance: Instance) => instance.send("GET", "/api/items");

const idsFound = async (instance: Instance, query: string) =>
  (await instance.read("GET", `/api/items${query}`, ItemListResponseSchema)).items
    .map(({ id }) => id)
    .toSorted((left, right) => left - right);

async function identityChanges(zip: Uint8Array): Promise<number> {
  const into = await Instance.start();

  try {
    await into.setUp();
    into.database.exec("create table identity_changes (value text not null)");
    into.database.exec(
      "create trigger identity_changed after update of value on database_identity begin insert into identity_changes values (new.value); end",
    );
    await startedRestore(into, zip);
    await restoredDone(into);

    return into.database.rowCount("identity_changes");
  } finally {
    await into.close();
  }
}

describe("a Restore of an Export that took several slices brings the library back under its own ids", () => {
  let source: Instance;
  let library: SavedLibrary;
  let zip: Uint8Array;
  let entries: Entries;
  let topId: number;
  let merges: ReturnType<typeof proposedMerges>;

  before(async () => {
    source = await Instance.start();
    await source.setUp();
    library = await savedLibrary(source, EXPORT_LIBRARY);
    topId = Math.max(...library.ids);
    assert.equal((await source.send("DELETE", `/api/items/${String(topId)}`)).status, 204);
    assert.equal((await source.send("PATCH", "/api/settings/look", { theme: "dark" })).status, 204);
    merges = proposedMerges(source);
    zip = await exportedZip(source);
    entries = await entriesOf(zip);
  });

  after(() => source.close());

  describe("a damaged entry in the second check region", () => {
    let target: Instance;

    before(async () => {
      target = await Instance.start();
      await target.setUp();
    });

    after(() => target.close());

    it("is found, because the check walks the whole zip in regions of 8.25 MiB and not only its first", async () => {
      const directory = await directoryOf(zip);
      const last = directory.entries.findLast(({ name }) => name.includes("/post-"));

      assert.ok(last !== undefined);

      const at = dataStartOf(last) + last.size - 1;

      assert.ok(at > RESTORE_CHECK_BYTES, "the damaged byte lies past the first region");

      const damaged = zip.slice();

      damaged[at] = (damaged[at] ?? 0) ^ 0xff;
      await startedRestore(target, damaged);

      assert.equal((await settledRestore(target, ["failed"])).failure, "crc");
      assert.equal(target.database.rowCount("items"), 0);
    });
  });

  describe("a Restore of the whole zip", () => {
    let target: Instance;
    let started: number;
    let done: Awaited<ReturnType<typeof restoredDone>>;
    let databaseBefore: string;

    before(async () => {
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

    after(() => target.close());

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
      assert.equal(done.files, library.longTexts.size - 1);
      assert.equal(done.missingFiles, 0);
      assert.equal(done.keptHighlights, 0);
      assert.equal(recordLines(entries, "items").length, library.ids.length - 1);
    });

    it("gives every Item its id, text, Digest, Highlight and Note back, so the Reader shows what the source showed", async () => {
      const ids = library.ids.filter((id) => id !== topId);
      const [sourceItems, restoredItems] = await Promise.all([
        Promise.all(ids.map((id) => source.detail(id))),
        Promise.all(ids.map((id) => target.detail(id))),
      ]);

      assert.deepEqual(restoredItems, sourceItems);

      const marked = restoredItems.find(({ id }) => id === library.highlightedId);

      assert.equal(marked?.highlights.items.length, 1);
      assert.equal(marked?.note.body, NOTE_BODY);
    });

    it("puts the text stored beside an Item back, and lists the Items as the source does", async () => {
      const long = firstLongText(library);

      assert.equal((await target.detail(long.id)).postText, long.text);
      const page = await target.read("GET", "/api/items", ItemListResponseSchema);
      assert.equal(
        page.items.find(({ id }) => id === long.id)?.excerpt,
        "A long sentence that comes before the passage and fills the stored context. quartz seam A long sentence that comes after the passage and fills the stored context.",
      );
      assert.equal((await listed(target)).body, (await listed(source)).body);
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
      assert.equal(target.database.rowCount("jobs", "kind <> 'restore'"), 0);

      const [fromSource, fromTarget] = await Promise.all([
        paste(source, "after-restore", { title: "After the Restore" }),
        paste(target, "after-restore", { title: "After the Restore" }),
      ]);

      assert.equal(fromSource, topId + 1);
      assert.equal(fromTarget, fromSource);
    });

    it("names the database anew when it ends, so no browser entry kept for an id before it meets a restored Item, refuses each write a tab that read the earlier library sends by id, and names it anew for a Restore only where it inserts a record, a Reddit setting the destination lacked included, and not for the seeded ones", async (t) => {
      assert.notEqual(await databaseNameOf(target), databaseBefore);
      await resumedReplaced(t, zip);

      const otherId = library.textedIds.find((id) => id !== library.highlightedId);

      assert.ok(otherId !== undefined);
      const linkOnly = library.ids.find((id) => !library.textedIds.includes(id));

      assert.ok(linkOnly !== undefined);
      target.database.exec("update items set reason = 'network' where id = ?", linkOnly);

      const overview = ["POST", "/api/topics/Databases/overview", null] as const;
      const unprovided = await sentFromLibrary(target, databaseBefore, overview);

      await saveProvider(target);
      target.database.exec("update items set digest_failure = 'gave-up' where id = ?", otherId);

      const kept = await target.detail(library.highlightedId);
      const other = await target.detail(otherId);
      const [highlight] = kept.highlights.items;

      assert.ok(highlight !== undefined);

      const unchanged = () => ({
        jobs: target.database.rowCount("jobs"),
        tags: target.database.rowCount("tags"),
        open: target.database.rowCount("proposals", "state = 'open'"),
      });
      const counted = unchanged();
      const notePath = `/api/items/${String(kept.id)}/note`;
      const typed = { body: "Typed in a tab that read the library before.", revision: 1 };
      const writes = [
        ["PUT", notePath, typed],
        ["POST", `/api/items/${String(otherId)}/highlights`, highlightOf(other, MARKED_PASSAGE)],
        ["DELETE", `/api/items/${String(kept.id)}/highlights/${String(highlight.id)}`, null],
        ["POST", `/api/items/${String(otherId)}/digest`, null],
        ["POST", `/api/items/${String(linkOnly)}/digest`, null],
        ["POST", "/api/items/999999/digest", null],
        overview,
        ["POST", "/api/topics/a-topic-the-restore-left-out/overview", null],
        ["POST", `/api/proposals/${String(merges.accepted)}/accept`, null],
        ["POST", `/api/proposals/${String(merges.rejected)}/reject`, null],
        ["DELETE", `/api/items/${String(kept.id)}`, null],
      ] as const;
      const answers = [["a Topic overview before a Provider is saved", unprovided]];

      for (const write of writes) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- Each write must meet the library the writes before it left.
        answers.push([write[1], await sentFromLibrary(target, databaseBefore, write)]);
      }

      answers.push(
        ["an empty library name", await sentFromLibrary(target, "", writes[0])],
        ["no library header", await sentWithoutLibrary(target, writes[0])],
      );

      assert.deepEqual(
        answers,
        answers.map(([path]) => [path, LIBRARY_CHANGED]),
      );
      assert.equal(kept.note.body, NOTE_BODY);
      assert.deepEqual(await target.detail(kept.id), kept);
      assert.deepEqual(await target.detail(otherId), other);
      assert.deepEqual(unchanged(), counted);

      assert.equal(await deletedWithToken(target, linkOnly), 204);
      assert.equal((await restoreStatus(target)).database, await databaseNameOf(target));

      const empty = await Instance.start();

      try {
        await empty.setUp();

        const seededOnly = await identityChanges(await exportedZip(empty));

        assert.equal(
          (await empty.send("PUT", "/api/settings/reddit", { archiveFill: false })).status,
          200,
        );

        assert.deepEqual([seededOnly, await identityChanges(await exportedZip(empty))], [1, 2]);
      } finally {
        await empty.close();
      }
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

  it("keeps a restored Item's post text when the delete of an earlier Item with the same id lists its files late", async (t) => {
    const long = firstLongText(library);
    const target = await Instance.start();

    try {
      await target.setUp();
      target.database.exec("delete from sqlite_sequence where name = 'items'");
      target.database.exec(
        "insert into sqlite_sequence (name, seq) values ('items', ?)",
        long.id - 1,
      );
      assert.equal(await paste(target, "same-id", { title: "Same id", noDigest: true }), long.id);

      const { files } = target.core;
      const list = files.list.bind(files);
      const reached = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      let answered = false;

      t.mock.method(files, "list", async (...args: Parameters<typeof files.list>) => {
        if (!answered && args[0] === `items/${String(long.id)}/`) {
          reached.resolve();
          await release.promise;
        }

        return list(...args);
      });

      const deleting = target.send("DELETE", `/api/items/${String(long.id)}`).then((answer) => {
        answered = true;

        return answer;
      });

      await Promise.race([deleting, reached.promise]);
      await startedRestore(target, zip);
      await restoredDone(target);
      release.resolve();

      assert.equal((await deleting).status, 204);
      assert.equal((await target.detail(long.id)).postText, long.text);
    } finally {
      await target.close();
    }
  });
});
