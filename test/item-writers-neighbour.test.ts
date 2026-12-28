import assert from "node:assert/strict";

import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { beforeAll, it } from "vitest";

import { parseLink } from "../src/core/contract/links.ts";
import type { Database } from "../src/core/kernel/database.ts";
import { commit, written } from "../src/core/library-hold/change.ts";
import type { Change } from "../src/core/library-hold/change.ts";
import { highlights, items } from "../src/core/schema/schema.ts";
import type { HighlightRow } from "../src/core/schema/schema.ts";
import { itemFetchedAgain } from "../src/features/item/core/fetch-result.ts";
import { anchoredOutcome } from "../src/features/item/core/highlight-publish.ts";
import { itemPromoted, itemPromotedAndFetching } from "../src/features/item/core/item-renamed.ts";
import {
  itemPlaced,
  namedFilesMissing,
  topicItemsMoved,
} from "../src/features/item/core/item-rows.ts";
import { revisionRaisedAt } from "../src/features/item/core/revision-write.ts";
import { digestIndexed } from "../src/features/item/core/search-digest.ts";
import { itemTagsIndexed } from "../src/features/item/core/search-tags.ts";
import { snapshotDatabase } from "./instance-database.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { itemRows } from "./x-withdraw-fixtures.ts";
import { fullXItem } from "./x-withdraw-item.ts";

const POST = 1_000_000_000_000_050_000n;
const NOBODY = 999;
const ALWAYS = sql`1`;
const NEVER = sql`0`;
const EITHER = sql`${items.id} = 1 or ${items.id} = 3`;
const LINK = parseLink("https://x.com/someone/status/1000000000000099999");
const OTHER_TOPIC = sql`(select id from topics where key = 'other')`;
const FULL = `
  insert into topics (key, name) values ('other', 'Other');
  delete from pending_pages;
  insert into pending_pages (item_id, address, page) select id, normalized_url, '{}' from items;
  insert into media (id, item_id, kind, role, source_url, position, outcome, file_key, content_type, size)
    select id * 100, id, 'image', 'photo', 'https://pbs.twimg.com/a', 0, 'stored', 'items/' || id || '/a.png', 'image/png', 1 from items
    union all
    select id * 100 + 1, id, 'image', 'author-picture', 'https://pbs.twimg.com/b', 1, 'stored', 'items/' || id || '/b.png', 'image/png', 1 from items;
  update items set post_text = null, post_text_key = 'items/' || id || '/post-1-1.md', reason = 'gave-up';
`;
const UNFETCHED = "update items set fetched_at = null;";

interface Seeded {
  readonly address: string;
  readonly beside: string;
  readonly topic: number;
  readonly held: ReadonlyArray<HighlightRow>;
}

interface Case {
  readonly name: string;
  readonly script?: string;
  readonly change: (db: Database, seeded: Readonly<Seeded>) => Change | Promise<Change>;
  readonly touched: ReadonlyArray<string>;
}

const REVISED = "item_revisions.revision";
const files = (db: Database, owner: number, key: string) =>
  written(namedFilesMissing(db, [{ owner, key }]));
const again = (db: Database, itemId: number, onlyIf: SQL) =>
  itemFetchedAgain(db, itemId, { address: "https://x.com/a", now: 1, onlyIf });
const DIGEST = { title: "Another title", summary: "Another summary.", tagNames: ["other"] };

async function reanchored(db: Database, itemId: number, seeded: Readonly<Seeded>) {
  const { writes } = await anchoredOutcome(
    db,
    { writes: [] },
    { itemId, displayed: () => ({ post: "Nothing of it is left.", comments: [] }) },
    { itemId, threaded: true, leftOut: [], highlights: seeded.held },
  );

  return written(writes);
}

const CASES: ReadonlyArray<Case> = [
  {
    name: "gives an Item another Topic",
    change: (db) => written([itemPlaced(db, 1, OTHER_TOPIC)]),
    touched: [REVISED, "items.topic_id"],
  },
  {
    name: "gives an unknown Item a Topic",
    change: (db) => written([itemPlaced(db, NOBODY, OTHER_TOPIC)]),
    touched: [],
  },
  {
    name: "moves a listed Item out of a merged Topic",
    change: (db, { topic }) =>
      written([topicItemsMoved(db, { loser: topic, survivor: topic + 1, itemIds: [1] })]),
    touched: [REVISED, "items.topic_id"],
  },
  {
    name: "moves an Item that already left the merged Topic",
    script: "update items set topic_id = null where id = 1;",
    change: (db, { topic }) =>
      written([topicItemsMoved(db, { loser: topic, survivor: topic + 1, itemIds: [1] })]),
    touched: [],
  },
  {
    name: "marks a missing text file",
    change: (db) => files(db, 1, "items/1/post-1-1.md"),
    touched: [REVISED, "items.post_text_key"],
  },
  {
    name: "marks a missing author picture",
    change: (db) => files(db, 1, "items/1/b.png"),
    touched: [
      REVISED,
      "media.content_type",
      "media.file_key",
      "media.outcome",
      "media.reason",
      "media.size",
    ],
  },
  {
    name: "marks the text file of another Item as missing",
    change: (db) => files(db, 1, "items/3/post-1-1.md"),
    touched: [],
  },
  {
    name: "marks a missing photo",
    change: (db) => files(db, 1, "items/1/a.png"),
    touched: [
      REVISED,
      "media.content_type",
      "media.file_key",
      "media.outcome",
      "media.reason",
      "media.size",
    ],
  },
  {
    name: "fetches an Item again",
    change: (db) => again(db, 1, ALWAYS),
    touched: [REVISED, "items.reason", "jobs", "supplied_digests"],
  },
  {
    name: "fetches an Item again under a condition that also names another Item",
    change: (db) => again(db, 1, EITHER),
    touched: [REVISED, "items.reason", "jobs", "supplied_digests"],
  },
  {
    name: "fetches an Item again under a condition that does not hold",
    change: (db) => again(db, 1, NEVER),
    touched: [],
  },
  {
    name: "gives an unfetched Item its real address",
    script: UNFETCHED,
    change: (db, { address }) => written(itemPromoted(db, { id: 1, normalizedUrl: address }, LINK)),
    touched: [REVISED, "items.normalized_url", "pending_pages"],
  },
  {
    name: "gives an unfetched Item, known by its address alone, its real address and opens its fetch",
    script: UNFETCHED,
    change: (db, { address }) =>
      itemPromotedAndFetching(db, { id: undefined, normalizedUrl: address }, LINK, {
        address: LINK.normalizedUrl,
        now: 1,
      }),
    touched: [REVISED, "items.normalized_url", "pending_pages"],
  },
  {
    name: "gives a fetched Item another address",
    change: (db, { address }) => written(itemPromoted(db, { id: 1, normalizedUrl: address }, LINK)),
    touched: [],
  },
  {
    name: "gives an unfetched Item the address that another Item holds",
    script: UNFETCHED,
    change: (db, { address, beside }) =>
      written(itemPromoted(db, { id: 1, normalizedUrl: address }, parseLink(beside))),
    touched: [],
  },
  {
    name: "gives an Item a new address when its known address is that of another Item",
    script: UNFETCHED,
    change: (db, { beside }) => written(itemPromoted(db, { id: 1, normalizedUrl: beside }, LINK)),
    touched: [],
  },
  {
    name: "raises the revision at an address",
    change: (db, { address }) => written([revisionRaisedAt(db, address, EITHER_REVISION)]),
    touched: [REVISED],
  },
  {
    name: "raises the revision at an address under a condition that does not hold",
    change: (db, { address }) => written([revisionRaisedAt(db, address, NEVER)]),
    touched: [],
  },
  {
    name: "raises the revision at an address that no Item holds",
    change: (db) => written([revisionRaisedAt(db, LINK.normalizedUrl, ALWAYS)]),
    touched: [],
  },
  {
    name: "indexes another Digest",
    change: (db) => written(digestIndexed(db, 1, DIGEST, ["Another comment."])),
    touched: ["search_parts"],
  },
  {
    name: "indexes other Tags under a condition that also names another Item",
    change: (db) => written(itemTagsIndexed(db, [{ itemId: 1, names: ["other"] }], EITHER)),
    touched: ["search_parts"],
  },
  {
    name: "indexes other Tags under a condition that does not hold",
    change: (db) => written(itemTagsIndexed(db, [{ itemId: 1, names: ["other"] }], NEVER)),
    touched: [],
  },
  {
    name: "places the Highlights of an Item again, handed those of both Items",
    change: (db, seeded) => reanchored(db, 1, seeded),
    touched: ["highlights.start", "highlights.status", REVISED],
  },
];

const EITHER_REVISION = sql`item_revisions.item_id = 1 or item_revisions.item_id = 3`;

type Rows = Readonly<Record<string, ReturnType<typeof itemRows>["items"]>>;

function differences(before: Rows, after: Rows): ReadonlyArray<string> {
  return Object.entries(before)
    .flatMap(([table, old]) => {
      const now = after[table] ?? [];

      if (old.length !== now.length) return [table];

      const columns = new Set(
        old.flatMap((row, at) =>
          Object.keys(row).filter((column) => row[column] !== now[at]?.[column]),
        ),
      );

      return columns.has("id") ? [table] : Array.from(columns, (column) => `${table}.${column}`);
    })
    .toSorted();
}

let twoItems: Uint8Array;

beforeAll(async () => {
  const instance = await Instance.start({ secretKey: SECRET_KEY });

  try {
    await instance.setUp();
    await fullXItem(instance, POST);
    await fullXItem(instance, POST + 50n);
    twoItems = await snapshotDatabase(instance.databaseFile);
  } finally {
    await instance.close();
  }
});

it.each(CASES)("$name and leaves the Item beside it alone", async ({ script, change, touched }) => {
  const instance = await Instance.start({ snapshot: twoItems, secretKey: SECRET_KEY });

  try {
    const { database } = instance;
    const { db } = instance.core;

    database.script(FULL + (script ?? ""));

    const [one, beside] = await db
      .select({ id: items.id, address: items.normalizedUrl, topic: items.topicId })
      .from(items)
      .where(EITHER)
      .orderBy(items.id);

    assert.ok(one !== undefined && beside !== undefined);
    assert.deepEqual([one.id, beside.id], [1, 3]);

    const seeded = {
      address: one.address,
      beside: beside.address,
      topic: one.topic ?? 1,
      held: await db.select().from(highlights),
    };
    const [before, untouched] = [itemRows(instance, 1), itemRows(instance, 3)];

    assert.ok((await commit(db, { change: await change(db, seeded) })) !== null);
    assert.deepEqual(differences(before, itemRows(instance, 1)), touched);
    assert.deepEqual(itemRows(instance, 3), untouched);
  } finally {
    await instance.close();
  }
});
