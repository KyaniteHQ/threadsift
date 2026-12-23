import assert from "node:assert/strict";
import { it } from "node:test";

import { exportedZip } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { inOrder, paste } from "./library-fixtures.ts";
import {
  REPOSITORY,
  TARGETS,
  THREAD,
  ARTICLE,
  marked,
  published,
  queuedNote,
  readingState,
  storedItem,
  storePercent,
  storedReading,
  vaultOn,
  withdrawnByX,
} from "./reading-fixtures.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";
import { xAddressOf } from "./x-intake-fixtures.ts";
import { xClient } from "./x-thread-client.ts";
import { reply, thread } from "./x-thread-fixtures.ts";

const FIRST_CONTENT = {
  "a page": {
    stored: {},
    publish: (instance: Instance, id: number, url: string) =>
      paste(instance, "first", { title: "A page", url, noDigest: true }),
    replacement: ARTICLE,
  },
  "a thread without a post text": {
    stored: { source: "reddit", kind: "reddit-post" },
    publish: (instance: Instance, id: number) => published(instance, id, THREAD),
    replacement: { ...THREAD, thread: { ...THREAD.thread, postText: ARTICLE.postText } },
  },
  "a repository without a README and a description": {
    stored: {},
    publish: (instance: Instance, id: number) => published(instance, id, REPOSITORY),
    replacement: ARTICLE,
  },
} as const;

for (const target of TARGETS) {
  it(`${target.name} keeps a mark when an Item gets its first content, and clears it when other text replaces that`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;

    await vaultOn(db);

    await inOrder(
      Object.entries(FIRST_CONTENT),
      async ([what, { stored, publish, replacement }]) => {
        const url = `https://reading.invalid/${crypto.randomUUID()}`;
        const id = await storedItem(db, {
          ...stored,
          normalizedUrl: url,
          originalUrl: url,
          postText: null,
        });

        assert.equal((await marked(instance, id, { read: true, itemRevision: 0 })).status, 200);
        assert.equal(await queuedNote(db, id), 0);
        await publish(instance, id, url);
        assert.equal(await readingState(db, id), "Read", what);
        assert.equal(await queuedNote(db, id), 1, what);
        assert.equal((await instance.detail(id)).linkOnly, false, what);
        await publish(instance, id, url);
        assert.equal(await readingState(db, id), "Read", `${what} again`);

        const loaded = (await storedReading(db, id)).revision;

        await published(instance, id, replacement, ARTICLE.postText);
        assert.equal(await readingState(db, id), "Unread", `other text after ${what}`);

        const { revision } = await storedReading(db, id);
        const late = await marked(instance, id, { read: true, itemRevision: loaded });

        assert.partialDeepStrictEqual(late, {
          status: 409,
          code: "item-changed",
          item: { id, revision, readToEnd: false },
        });
        assert.equal(await readingState(db, id), "Unread", what);
      },
    );
  });

  it(`${target.name} keeps a mark without its percent when X shows the whole post no more, and through the content that comes after`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const post = "1000000000000000701";
    const { id } = await xClient(instance).saved({
      url: xAddressOf(post),
      content: JSON.stringify(thread([reply(1_000_000_000_000_000_702n, post)], { id: post })),
    });

    await instance.settledItem(id);

    const save = async (text: string) => {
      await xClient(instance).saved({
        url: xAddressOf(post),
        content: JSON.stringify(thread([], { id: post, text })),
      });
      await instance.settledItem(id);
    };
    const withdraw = async () => {
      assert.deepEqual(await withdrawnByX(instance, post), { kind: "applied" });
    };
    const revised = async () => (await storedReading(db, id)).revision;

    await marked(instance, id, { read: true, itemRevision: await revised() });
    await storePercent(db, id, 70);
    assert.equal(await readingState(db, id), "Read 70");
    await withdraw();
    assert.equal(await readingState(db, id), "Read");
    await save("The post, which X shows again.");
    assert.equal(await readingState(db, id), "Read");
    await save("The post with other words.");
    assert.equal(await readingState(db, id), "Unread");
    await storePercent(db, id, 40);
    await withdraw();
    assert.equal(await readingState(db, id), "Unread");
  });

  it(`${target.name} refuses a mark made on the library that a Restore replaced, for an Item with the same id and revision`, async (t) => {
    const source = await Instance.start();

    t.after(() => source.close());
    await source.setUp();
    await paste(source, "restored", { title: "Restored" });

    const zip = await exportedZip(source);
    const { instance, refresh } = await target(t);
    const { db } = instance.core;
    const library = instance.database.libraryName();

    await startedRestore(instance, zip);
    await restoredDone(instance);
    await refresh();
    assert.notEqual(instance.database.libraryName(), library);

    const id = 1;
    const { revision: itemRevision } = await storedReading(db, id);

    assert.partialDeepStrictEqual(
      await marked(instance, id, { read: true, itemRevision, library }),
      { status: 412, code: "library-changed" },
    );
    assert.equal(await readingState(db, id), "Unread");
    assert.equal((await marked(instance, id, { read: true, itemRevision })).status, 200);
    assert.equal(await readingState(db, id), "Read");
  });
}
