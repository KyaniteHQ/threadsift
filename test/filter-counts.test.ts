import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import type { CountedName, FilterCounts } from "../src/core/contract/filter-counts-contract.ts";
import { ItemListResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { keepNote, pageOf } from "./highlights-page-fixtures.ts";
import { Instance } from "./instance.ts";
import { paste, REDDIT_THREAD } from "./library-fixtures.ts";
import { keepPassage, textHolding } from "./lost-highlight-fixtures.ts";

const counted = (named: ReadonlyArray<Readonly<Pick<CountedName, "name" | "count">>>) =>
  named.flatMap(({ name, count }) => (count > 0 ? [`${name} ${String(count)}`] : [])).toSorted();

const linesOf = ({ sources, topics, tags }: Pick<FilterCounts, "sources" | "topics" | "tags">) => ({
  sources: counted(sources.map(({ key, count }) => ({ name: key, count }))),
  topics: counted(topics),
  tags: counted(tags),
});

type Case = readonly [string, ReturnType<typeof linesOf>];

describe("each filter counts what every other filter and the search leave, and ignores its own choice", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();

    const first = await paste(instance, "first", {
      title: "Quokka guide",
      topic: "Reading",
      tags: ["alpha", "shared"],
      postText: textHolding("quokka passage"),
    });
    const second = await paste(instance, "second", {
      title: "Bilby recipe",
      topic: "Cooking",
      tags: ["beta", "shared"],
      postText: textHolding("bilby passage"),
    });
    const thread = await paste(instance, "thread", {
      title: "Quokka thread",
      topic: "Reading",
      tags: ["beta"],
      url: "https://www.reddit.com/r/science/comments/q1/a_thread/",
      content: JSON.stringify(REDDIT_THREAD),
    });

    await paste(instance, "bare", { title: "Untouched", topic: "Cooking", tags: ["alpha"] });

    await keepPassage(instance, first, "quokka passage");
    await keepPassage(instance, second, "bilby passage");
    await keepNote(instance, Date.now(), { itemId: first, body: "wombat one", revision: 0 });
    await keepNote(instance, Date.now(), { itemId: thread, body: "wombat two", revision: 0 });

    const cleared = await keepNote(instance, Date.now(), {
      itemId: second,
      body: "cleared soon",
      revision: 0,
    });

    await keepNote(instance, Date.now(), {
      itemId: second,
      body: " ",
      revision: cleared.note.revision,
    });
  });

  afterAll(() => instance.close());

  it("on the library's list", async () => {
    const cases: ReadonlyArray<Case> = [
      [
        "",
        {
          sources: ["article 3", "reddit 1"],
          topics: ["Cooking 2", "Reading 2"],
          tags: ["alpha 2", "beta 2", "shared 2"],
        },
      ],
      [
        "?tag=beta",
        {
          sources: ["article 1", "reddit 1"],
          topics: ["Cooking 1", "Reading 1"],
          tags: ["alpha 2", "beta 2", "shared 2"],
        },
      ],
      [
        "?source=article&topic=Cooking",
        {
          sources: ["article 2"],
          topics: ["Cooking 2", "Reading 1"],
          tags: ["alpha 1", "beta 1", "shared 1"],
        },
      ],
      [
        "?q=quokka",
        {
          sources: ["article 1", "reddit 1"],
          topics: ["Reading 2"],
          tags: ["alpha 1", "beta 1", "shared 1"],
        },
      ],
      [
        "?q=quokka&source=reddit&tag=shared",
        { sources: ["article 1"], topics: [], tags: ["beta 1"] },
      ],
    ];
    const answers = await Promise.all(
      cases.map(([query]) => instance.read("GET", `/api/items${query}`, ItemListResponseSchema)),
    );

    assert.deepEqual(
      answers.map(({ counts }) => linesOf(counts)),
      cases.map(([, expected]) => expected),
    );
  });

  it("on the Highlights page, where it counts Highlights and Notes and not their Items", async () => {
    const cases: ReadonlyArray<Case> = [
      [
        "",
        {
          sources: ["article 3", "reddit 1"],
          topics: ["Cooking 1", "Reading 3"],
          tags: ["alpha 2", "beta 2", "shared 3"],
        },
      ],
      [
        "?tag=beta",
        {
          sources: ["article 1", "reddit 1"],
          topics: ["Cooking 1", "Reading 1"],
          tags: ["alpha 2", "beta 2", "shared 3"],
        },
      ],
      [
        "?q=wombat&source=article",
        {
          sources: ["article 1", "reddit 1"],
          topics: ["Reading 1"],
          tags: ["alpha 1", "shared 1"],
        },
      ],
      [
        "?q=passage",
        {
          sources: ["article 2"],
          topics: ["Cooking 1", "Reading 1"],
          tags: ["alpha 1", "beta 1", "shared 2"],
        },
      ],
    ];
    const answers = await Promise.all(cases.map(([query]) => pageOf(instance, query)));

    assert.deepEqual(
      answers.map(({ counts }) => linesOf(counts)),
      cases.map(([, expected]) => expected),
    );
  });
});
