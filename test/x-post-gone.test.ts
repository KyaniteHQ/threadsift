import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it, onTestFinished } from "vitest";

import type { Item } from "../src/core/contract/item-wire.ts";
import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { faceOf, isCalmNotice, itemNotice } from "../web/src/paste/paste-card.ts";
import { GROK_BOT_IN_FLIGHT, botInstance } from "./bot-task-fixtures.ts";
import { atClock } from "./clock-fixtures.ts";
import type { Instance, Json } from "./instance.ts";
import { jobLoopIdle, until } from "./library-fixtures.ts";
import { outsideServer } from "./outside-server.ts";
import { DIGEST } from "./supplied-digest-fixtures.ts";
import { checkedByX, savedPost } from "./x-check-fixtures.ts";
import { insertedXItem, xAddressOf } from "./x-intake-fixtures.ts";
import { reportedGone } from "./x-lease-apply.ts";
import { recorded } from "./x-oembed-fixtures.ts";
import { xClient } from "./x-thread-client.ts";
import { thread } from "./x-thread-fixtures.ts";

const HIDDEN =
  "X doesn’t show this post publicly. The account may be suspended or protected. Only the link is saved.";

const ABSENT =
  "X doesn’t show this post. It may have been deleted or may not exist. Only the link is saved.";

const ANSWERS = {
  hidden: () => new Response(recorded("status-403.json"), { status: 403 }),
  absent: () => new Response(recorded("status-404.html"), { status: 404 }),
  silent: () => new Response(null, { status: 503 }),
} as const;

const shownBy = (item: Readonly<Item>) => [
  item.status,
  item.xNote,
  item.retry,
  itemNotice(item),
  isCalmNotice(item),
  faceOf({ seq: 1, kind: "item", itemId: item.id, change: "known", url: item.originalUrl }, [item])
    ?.actions,
];

describe("a post that X does not show, when the Grok Bot is the reader", () => {
  let instance: Instance;
  let publisher: Awaited<ReturnType<typeof outsideServer>>;
  let answer: keyof typeof ANSWERS = "hidden";
  let post = 2_200_000_000_000_000_000n;

  const nextId = () => String((post += 1n));
  const tasks = (itemId: number) => instance.database.rowCount("ai_tasks", "item_id = ?", itemId);

  beforeAll(async () => {
    publisher = await outsideServer(() => ANSWERS[answer](), ["publish.x.com"]);
    instance = await botInstance();
    Object.assign(instance.core, { network: publisher.network });
  });

  afterAll(async () => {
    await instance.close();
    await publisher.stop();
  });

  async function read(id: string, sent: Readonly<{ digest?: Json }> = {}) {
    const { status } = await instance.send("POST", "/api/v1/items", {
      url: xAddressOf(id),
      ...sent,
    });

    assert.ok(status === 200 || status === 201, String(status));
    await jobLoopIdle(instance);

    return instance.settledItem(
      instance.database.count(
        "select id as n from items where normalized_url = ?",
        `https://x.com/i/status/${id}`,
      ),
    );
  }

  it("says that X hides it, asks the bot nothing and offers no retry", async () => {
    answer = "hidden";

    const item = await read(nextId(), { digest: DIGEST });

    assert.deepEqual(shownBy(item), ["ready", "x-post-hidden", null, HIDDEN, true, "open"]);
    assert.equal(tasks(item.id), 0);
    assert.equal(instance.database.rowCount("supplied_digests", "item_id = ?", item.id), 0);
  });

  it("says that a saved link leads to no post when X answers 404 on a new read", async () => {
    answer = "absent";

    const id = nextId();

    insertedXItem(instance, id);

    const item = await read(id);

    assert.deepEqual(shownBy(item), ["ready", "x-post-absent", null, ABSENT, true, "open"]);
    assert.equal(tasks(item.id), 0);
  });

  it("keeps the saved copy of a post that X hides later", async () => {
    const id = nextId();
    const saved = await xClient(instance).saved({
      url: xAddressOf(id),
      content: JSON.stringify(thread([], { id, text: "The words of the post." })),
    });

    answer = "hidden";

    const item = await read(id);

    assert.equal(item.id, saved.id);
    assert.equal((await instance.detail(item.id)).postText, "The words of the post.");
    assert.match(itemNotice(item) ?? "", /The saved copy is still available\.$/u);
    assert.equal(item.retry, null);
  });

  it("does not ask X while the bot has no room for the post", async () => {
    const id = nextId();

    answer = "hidden";
    insertedXItem(instance, id);
    instance.database.exec(
      "insert into ai_tasks (kind, inputs, input_revision, executor, deadline, state, purpose) select 'digest', '{}', 1, 'grok-bot', ?, 'running', 'verify' from json_each(?)",
      Number.MAX_SAFE_INTEGER,
      JSON.stringify(Array.from({ length: GROK_BOT_IN_FLIGHT }, (_, at) => at)),
    );

    const asked = publisher.asked.length;

    await instance.send("POST", "/api/v1/items", { url: xAddressOf(id) });
    await until(
      "the read waits for the bot",
      () => instance.database.rowCount("jobs", "kind = 'fetch' and wait_reason = 'grok-bot'"),
      (count) => count === 1,
    );
    assert.equal(publisher.asked.length, asked);
    instance.database.exec("delete from ai_tasks where purpose = 'verify'");
  });

  it("asks the bot when X gives no clear answer", async () => {
    answer = "silent";

    const id = nextId();

    insertedXItem(instance, id);
    await instance.send("POST", "/api/v1/items", { url: xAddressOf(id) });

    await until(
      "the bot has a task for the post",
      () => instance.database.rowCount("ai_tasks", "kind = 'x_intake'"),
      (count) => count === 1,
    );
  });
});

const CHECKS = {
  "Check now": async (instance: Instance) => {
    assert.equal((await instance.send("POST", "/api/settings/x-api/check")).status, 200);
  },
  "the Daily check": async (instance: Instance) => {
    const start = Date.now();

    for (const minutes of [0, 1]) {
      await atClock(
        () => start + minutes * MINUTE_MS,
        () => instance.tick(),
      );
    }
  },
} as const;

it.each(["Check now", "the Daily check"] as const)(
  "%s removes the text of a deleted post and of one that X hides, also after a read that kept it",
  async (check) => {
    const deleted = "1000000000000000811";
    const hidden = "1000000000000000812";
    const kept = "1000000000000000813";
    const { instance } = await checkedByX(
      { onTestFinished },
      { removed: [deleted], hidden: [hidden, kept] },
    );
    const ids = [
      await savedPost(instance, deleted),
      await savedPost(instance, hidden),
      await savedPost(instance, kept),
    ];

    instance.database.exec(
      "update items set fetch_result = 'status', x_note = 'x-post-hidden' where id = ?",
      ids[2] ?? 0,
    );

    await CHECKS[check](instance);

    const items = await until(
      "the check removed the three texts",
      () => Promise.all(ids.map((id) => instance.settledItem(id))),
      (found) => found.every(({ linkOnly }) => linkOnly),
    );

    assert.deepEqual(
      items.map((item) => shownBy(item)),
      [
        ["ready", "x-post-absent", null, ABSENT, true, "open"],
        ["ready", "x-post-hidden", null, HIDDEN, true, "open"],
        ["ready", "x-post-hidden", null, HIDDEN, true, "open"],
      ],
    );
    assert.deepEqual(await reportedGone(instance, hidden), {
      kind: "applied",
      removed: 0,
      refreshed: 0,
    });
  },
);
