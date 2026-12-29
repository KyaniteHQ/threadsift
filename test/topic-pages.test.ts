import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it, vi, onTestFinished } from "vitest";

import { TopicPageSchema } from "../src/core/contract/topic-overview-contract.ts";
import { topicApiPath } from "../src/core/contract/topic-path.ts";
import { DatabaseContext } from "../web/src/data/database-context.ts";
import { LibraryStoreContext, useNewLibraryStore } from "../web/src/store/library-store.ts";
import { useTopicPage } from "../web/src/topics/use-topic-page.ts";
import { answering } from "./hook-page.ts";
import { Instance } from "./instance.ts";
import { pasteInOrder } from "./library-fixtures.ts";
import { DATABASE, lastDrawn, openOn, reactPage } from "./react-page.ts";
import { until } from "./until.ts";

const { createElement } = await import("react");

type Row = readonly [slug: string, topic: string, title: string, summary: string];

describe("a Topic page lists the Items of one Topic with their Summary lines, whichever way the Topic is spelled", () => {
  let instance: Instance;
  let saved: Readonly<Record<string, number | undefined>> = {};

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();

    const rows: ReadonlyArray<Row> = [
      [
        "ferries",
        "İstanbul",
        "Ferries across the Bosphorus",
        "Ferries cross the strait all day.\nThey cost less than a taxi.",
      ],
      ["bridges", "istanbul", "Bridges over the Bosphorus", "Three bridges join the two shores."],
      ["embeddings", "AI/ML", "Embeddings explained", "Embeddings map text to vectors."],
      ["one-dot", ".", "A single dot", "The Topic is one dot."],
      ["two-dots", "..", "Two dots", "The Topic is two dots."],
      ["cafe", "Caf\u00E9", "Where to sit", "A place to read."],
      ["tilde-dots", "~..", "A tilde and two dots", "The Topic is a tilde and two dots."],
    ];

    const ids = await pasteInOrder(
      instance,
      rows.map(([slug, topic, title, summary]) => [slug, { title, topic, summary }] as const),
    );

    saved = Object.fromEntries(rows.map(([slug], at) => [slug, ids[at]]));
  });

  afterAll(() => instance.close());

  const page = (key: string) => instance.read("GET", topicApiPath(key), TopicPageSchema);

  it("answers the Topic's Items with their Summary lines, newest saved first", async () => {
    const { topic, items } = await page("istanbul");

    assert.deepEqual(topic, { key: "istanbul", name: "İstanbul", color: 1, itemCount: 2 });
    assert.deepEqual(
      items.map(({ id, title, summary }) => [id, title, summary]),
      [
        [saved["bridges"], "Bridges over the Bosphorus", "Three bridges join the two shores."],
        [
          saved["ferries"],
          "Ferries across the Bosphorus",
          "Ferries cross the strait all day.\nThey cost less than a taxi.",
        ],
      ],
    );
  });

  it("gives İstanbul, istanbul and the dotted capital written as I and a combining dot one page", async () => {
    const lower = await page("istanbul");

    assert.deepEqual(await page("İstanbul"), lower);
    assert.deepEqual(await page("I\u0307stanbul"), lower);
    assert.deepEqual(await page("  ISTANBUL "), lower);
  });

  it("gives a letter with an accent one page, written as one character or as two", async () => {
    const { topic, items } = await page("caf\u00E9");

    assert.deepEqual([topic.name, items.map(({ id }) => id)], ["Caf\u00E9", [saved["cafe"]]]);
    assert.deepEqual(await page("Cafe\u0301"), await page("caf\u00E9"));
  });

  it("answers for the old name of a merged Topic, also when a merged Tag had that name", async () => {
    instance.database.script(`
      insert into tags (key, name) values ('ferries', 'Ferries');
      insert into pins (kind, from_key, into_tag_id)
        select 'tag-merge', old, tags.id from tags, (select 'boats' as old union select 'ships') where key = 'ferries';
      insert into pins (kind, from_key, into_topic_id)
        select 'topic-merge', 'boats', id from topics where key = 'istanbul';
    `);

    assert.deepEqual(await page("Boats"), await page("istanbul"));
    assert.equal((await instance.send("GET", topicApiPath("ships"))).status, 404);
  });
});

const answerOf = (id: number, next: string | null) =>
  TopicPageSchema.parse({
    topic: { key: "reading", name: "Reading", color: 1, itemCount: 3 },
    overview: {
      state: "idle",
      text: null,
      cited: [],
      builtFrom: 0,
      provider: true,
    },
    disagreements: [],
    items: [
      {
        id,
        source: "article",
        title: "A page",
        summary: "A line.",
        image: null,
        savedAt: id,
      },
    ],
    next,
  });

describe("a Topic page the owner reads", () => {
  const page = reactPage();
  const route = { replace: () => {}, visit: 0 };

  async function opened() {
    const shown = vi.fn<(form: ReturnType<typeof useTopicPage>) => void>();

    function Topic() {
      shown(useTopicPage("reading", route));

      return null;
    }

    function Library() {
      return createElement(
        LibraryStoreContext,
        { value: useNewLibraryStore() },
        createElement(Topic),
      );
    }

    const { close } = await openOn(
      page,
      createElement(DatabaseContext, { value: DATABASE }, createElement(Library)),
    );

    return { shown, close };
  }

  it("keeps its Items when the Overview press and the read after it both fail", async (t) => {
    const answer = answering(t, () => Response.json(answerOf(1, "second")));
    const { shown, close } = await opened();
    onTestFinished(close);
    const state = () => lastDrawn(shown).state;

    await until(() => state().status === "ready");
    answer(() => Promise.reject(new Error("offline")));
    lastDrawn(shown).writeOverview();
    await until(() => {
      const now = state();

      return now.status === "ready" && now.overview.state === "failed";
    });

    const kept = state();

    assert.ok(kept.status === "ready");
    assert.deepEqual([kept.items.map(({ id }) => id), kept.next], [[1], "second"]);
  });

  it("offers the next page again when a failed read ended the first try", async (t) => {
    const answer = answering(t, (path) =>
      path.endsWith("cursor=second")
        ? Promise.withResolvers<Response>().promise
        : Response.json(answerOf(2, "second")),
    );
    const { shown, close } = await opened();
    onTestFinished(close);
    const state = () => lastDrawn(shown).state;

    await until(() => state().status === "ready");
    assert.equal(lastDrawn(shown).loadMore(), true);
    answer(() => Promise.reject(new Error("offline")));
    lastDrawn(shown).writeOverview();
    await until(() => {
      const now = state();

      return now.status === "ready" && now.overview.state === "failed";
    });

    const asked: Array<string> = [];

    answer((path) => {
      asked.push(path);

      return Response.json(answerOf(1, null));
    });
    assert.equal(lastDrawn(shown).loadMore(), true, "the button works again");
    await until(() => {
      const now = state();

      return now.status === "ready" && now.next === null;
    });

    const now = state();

    assert.deepEqual(now.status === "ready" ? now.items.map(({ id }) => id) : [], [2, 1]);
    assert.deepEqual(
      asked.map((path) => path.endsWith("cursor=second")),
      [true],
    );
  });

  it("adds each further page once, in order, until no page is left", async (t) => {
    answering(t, (path) => {
      if (path.endsWith("cursor=third")) return Response.json(answerOf(1, null));

      return Response.json(
        path.endsWith("cursor=second") ? answerOf(2, "third") : answerOf(3, "second"),
      );
    });

    const { shown, close } = await opened();
    onTestFinished(close);
    const listed = () => {
      const { state } = lastDrawn(shown);

      return state.status === "ready" ? state.items.map(({ id }) => id) : [];
    };

    await until(() => listed().length === 1);
    lastDrawn(shown).loadMore();
    await until(() => listed().length === 2);
    lastDrawn(shown).loadMore();
    await until(() => listed().length === 3);

    assert.deepEqual(listed(), [3, 2, 1]);
    assert.equal(lastDrawn(shown).loadMore(), false, "no page is left");
  });
});
