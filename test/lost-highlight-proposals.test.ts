import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { propose } from "./accept-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import {
  keepLostHighlight,
  keepPassage,
  proposeLost,
  readPage,
  textHolding,
} from "./lost-highlight-fixtures.ts";
import { proposeTopics } from "./topic-accept-fixtures.ts";

describe("lost-Highlight Proposals beside Tag and Topic rows", () => {
  let instance: Instance;
  let gone: Awaited<ReturnType<typeof keepLostHighlight>>;
  let ambiguous: Awaited<ReturnType<typeof keepLostHighlight>>;
  let lostIds: ReadonlyArray<number>;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    await paste(instance, "one", { title: "One", topic: "ML", tags: ["ml", "llm"] });
    await paste(instance, "two", {
      title: "Two",
      topic: "Machine learning",
      tags: ["llm", "llms"],
    });
    propose(instance, ["llms", "llm"]);
    proposeTopics(instance, ["ML", "Machine learning"]);

    const bareItem = await paste(instance, "bare", {
      title: "unused",
      noDigest: true,
      pageTitle: "Fetched title",
      postText: textHolding("a bare passage"),
    });

    const bareHighlight = await keepPassage(instance, bareItem, "a bare passage");

    await paste(instance, "bare", {
      title: "unused",
      noDigest: true,
      pageTitle: "Fetched title",
      postText: textHolding("another"),
    });
    gone = await keepLostHighlight(instance, "gone", "gone", "the quoted passage");
    ambiguous = await keepLostHighlight(instance, "ambiguous", "ambiguous");

    await proposeLost(instance, bareHighlight);
    lostIds = [
      await proposeLost(instance, gone.highlightId),
      await proposeLost(instance, ambiguous.highlightId),
    ];
  });

  afterAll(() => instance.close());

  it("gives a lost Highlight its quote and its Item, and no reason", async () => {
    const [newest] = (await readPage(instance)).proposals;

    assert.deepEqual(newest, {
      id: lostIds[1],
      kind: "highlight-lost",
      state: "open",
      highlight: {
        id: ambiguous.highlightId,
        quote: "the passage of ambiguous",
        item: { id: ambiguous.itemId, source: "article", title: "Title of ambiguous" },
      },
    });
  });
});
