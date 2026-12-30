import assert from "node:assert/strict";

import { afterAll, beforeAll, it } from "vitest";
import { z } from "zod";

import { Instance, SECRET_KEY } from "./instance.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { itemRows } from "./x-withdraw-fixtures.ts";
import { fullXItem } from "./x-withdraw-item.ts";
import type { FullXItem } from "./x-withdraw-item.ts";

const COUNTED = {
  digests: 1,
  item_tags: 2,
  notes: 1,
  supplied_digests: 1,
  thread_comments: 2,
  x_posts: 3,
};

const UNDIGESTED = { digests: 0, item_tags: 0, supplied_digests: 0 };
const DERIVED = ["digest-title", "key-points", "tags", "topic"];
const EMPTIED = {
  marks: ["own words", "quoted words", "later words", "kept words", "plain words"],
  search: [...DERIVED, "author", "comment", "post-text", "title"],
  counts: { ...UNDIGESTED, thread_comments: 0, x_posts: 0 },
  topics: 0,
};

const REPEATED = "a copy of the file opens after every single restore";

const REMOVALS = [
  { name: "the post", part: "id", lost: EMPTIED },
  {
    name: "a reply the Digest did not keep",
    part: "plain",
    lost: { marks: ["plain words"], counts: { thread_comments: 1 } },
  },
  {
    name: "a Kept comment",
    part: "kept",
    lost: {
      marks: ["kept words"],
      search: DERIVED,
      counts: { ...UNDIGESTED, thread_comments: 1 },
      topics: 0,
    },
  },
  {
    name: "a reply that only the Digest waiting to be published keeps",
    part: "plain",
    before: ({ itemId, plain }) =>
      `update supplied_digests set kept_comments = '["${plain}"]' where item_id = ${String(itemId)}`,
    lost: {
      marks: ["plain words"],
      search: DERIVED,
      counts: { ...UNDIGESTED, thread_comments: 1 },
      topics: 0,
    },
  },
  {
    name: "a reply whose words the Digest repeats",
    part: "plain",
    before: ({ itemId, plain }) => `
      update thread_comments set body = 'Dave: ${REPEATED}.' where item_id = ${String(itemId)} and id = '${plain}';
      update digests set key_points = '["He says that ${REPEATED}"]' where item_id = ${String(itemId)}`,
    lost: {
      marks: ["plain words"],
      search: DERIVED,
      counts: { ...UNDIGESTED, thread_comments: 1 },
      topics: 0,
    },
  },
  {
    name: "a reply that the store lost while its Highlight stayed",
    part: "plain",
    before: ({ itemId, plain }) =>
      `delete from thread_comments where item_id = ${String(itemId)} and id = '${plain}'`,
    lost: { marks: ["plain words"], counts: { thread_comments: 1 } },
  },
  {
    name: "a reply that only a Highlight still holds and the Digest repeats",
    part: "plain",
    before: ({ itemId, plain }) => `
      delete from thread_comments where item_id = ${String(itemId)} and id = '${plain}';
      update highlights set exact = '${REPEATED}' where item_id = ${String(itemId)} and comment_id = '${plain}';
      update digests set key_points = '["He says that ${REPEATED}"]' where item_id = ${String(itemId)}`,
    lost: {
      marks: ["plain words"],
      search: DERIVED,
      counts: { ...UNDIGESTED, thread_comments: 1 },
      topics: 0,
    },
  },
  {
    name: "a reply whose words the Digest repeats and only the text around a Highlight still holds",
    part: "plain",
    before: ({ itemId, plain }) => `
      delete from thread_comments where item_id = ${String(itemId)} and id = '${plain}';
      update highlights set prefix = 'a copy of the file ', exact = 'opens', suffix = ' after every single restore' where item_id = ${String(itemId)} and comment_id = '${plain}';
      update digests set key_points = '["He says that ${REPEATED}"]' where item_id = ${String(itemId)}`,
    lost: {
      marks: ["plain words"],
      search: DERIVED,
      counts: { ...UNDIGESTED, thread_comments: 1 },
      topics: 0,
    },
  },
  {
    name: "a quoted post",
    part: "quoted",
    lost: {
      marks: ["quoted words"],
      search: DERIVED,
      counts: { ...UNDIGESTED, x_posts: 2 },
      topics: 0,
    },
  },
  {
    name: "an Author thread follow-up",
    part: "followUp",
    lost: {
      marks: ["later words"],
      search: DERIVED,
      counts: { ...UNDIGESTED, x_posts: 2 },
      topics: 0,
    },
  },
  {
    name: "a quoted post whose place is outside the post text",
    part: "quoted",
    misplaced: true,
    lost: EMPTIED,
  },
  {
    name: "nothing, but an edit of the post",
    part: "id",
    action: "rehydrate",
    lost: { counts: { supplied_digests: 0 } },
  },
] satisfies ReadonlyArray<Removal>;

interface Removal {
  readonly name: string;
  readonly part: "id" | "quoted" | "followUp" | "kept" | "plain";
  readonly action?: "delete" | "rehydrate";
  readonly misplaced?: boolean;
  readonly before?: (item: FullXItem) => string;
  readonly lost: {
    readonly marks?: ReadonlyArray<string>;
    readonly search?: ReadonlyArray<string>;
    readonly counts?: Readonly<Partial<typeof COUNTED>>;
    readonly topics?: number;
  };
}

const Marks = z.object({ exact: z.string(), status: z.string() });
const Parts = z.object({ kind: z.string(), body: z.string() });

let instance: Instance;

beforeAll(async () => {
  instance = await Instance.start({ secretKey: SECRET_KEY });
  await instance.setUp();
});

afterAll(() => instance.close());

function left(itemId: number) {
  const { rows, rowCount } = instance.database;

  return {
    marks: rows(
      Marks,
      "select exact, status from highlights where item_id = ? order by id",
      itemId,
    ).map(({ exact, status }) => `${exact} ${status}`),
    search: rows(
      Parts,
      "select kind, body from search_parts where item_id = ? order by kind, id",
      itemId,
    ),
    counts: Object.fromEntries(
      Object.keys(COUNTED).map((table) => [table, rowCount(table, "item_id = ?", itemId)]),
    ),
    topics: rowCount("items", "id = ? and topic_id is not null", itemId),
  };
}

let post = 1_000_000_000_000_010_000n;

it.each<Removal>(REMOVALS)(
  "removes only what belongs to it, and no row of another Item, when X reports $name",
  async ({ part, action = "delete", misplaced = false, before, lost }) => {
    post += 100n;

    const item = await fullXItem(instance, post);
    const { itemId } = item;
    const beside = await fullXItem(instance, post + 50n);
    const untouched = itemRows(instance, beside.itemId);
    const full = left(itemId);

    assert.deepEqual(full.counts, COUNTED);

    if (misplaced) {
      instance.database.exec(
        "update x_posts set start = 1000000 where item_id = ? and role = 'quoted'",
        itemId,
      );
    }

    if (before !== undefined) instance.database.script(before(item));

    await appliedUnderLease(instance, [{ id: item[part], action }], Date.now());

    const now = left(itemId);
    const { marks = [], search = [], counts = {}, topics = 1 } = lost;
    const gone = new Set<string>(marks);
    const { postText, title, author } = await instance.detail(itemId);
    const shown = JSON.stringify([postText, title, now.search]);
    const texts = [
      ["post-text", postText],
      ["title", title],
    ];

    assert.deepEqual(
      now.marks,
      full.marks.filter((mark) => !gone.has(mark.replace(" attached", ""))),
    );
    assert.deepEqual(
      now.search,
      full.search.flatMap(({ kind, body }) => {
        const quoted =
          (kind === "highlight" || kind === "comment") &&
          marks.some((words) => body.includes(words));

        if (search.includes(kind) || quoted) return [];

        return [{ kind, body: texts.find(([of]) => of === kind)?.[1] ?? body }];
      }),
    );
    for (const words of marks) assert.ok(!shown.includes(words), `${words} is still stored`);

    assert.equal(author === null, search.includes("post-text"));
    assert.deepEqual(now.counts, { ...COUNTED, ...counts });
    assert.equal(now.topics, topics);
    assert.deepEqual(itemRows(instance, beside.itemId), untouched);
  },
);

it("removes a quoted post and a reply that X reports in one run, and keeps the other Highlights", async () => {
  post += 100n;

  const { itemId, quoted, plain } = await fullXItem(instance, post);

  await appliedUnderLease(
    instance,
    [quoted, plain].map((id) => ({ id, action: "delete" as const })),
    Date.now(),
  );

  assert.deepEqual(
    left(itemId).marks.map((mark) => mark.split(" ").slice(0, 2).join(" ")),
    ["own words", "later words", "kept words"],
  );
  assert.deepEqual(left(itemId).counts, {
    ...COUNTED,
    ...UNDIGESTED,
    thread_comments: 1,
    x_posts: 2,
  });
});
