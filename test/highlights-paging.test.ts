import assert from "node:assert/strict";

import { describe, it, onTestFinished } from "vitest";

import { HighlightsListResponseSchema } from "../src/core/contract/highlights-page-wire.ts";
import { NO_FILTERS } from "../web/src/base/filters.ts";
import { useHighlightsPage } from "../web/src/highlights/use-highlights-page.ts";
import { answering, drawnHook } from "./hook-page.ts";
import { reactPage } from "./react-page.ts";
import { until } from "./until.ts";

const pageOf = (id: number, next: string | null) =>
  Response.json(
    HighlightsListResponseSchema.parse({
      entries: [
        {
          kind: "note",
          id,
          text: "A Note.",
          date: id,
          item: {
            id,
            source: "article",
            title: "A page",
            titleLanguage: null,
            topicColor: null,
            image: null,
            savedAt: id,
          },
        },
      ],
      next,
      counts: { sources: [], topics: [], tags: [], total: 3, highlights: 0, notes: 3 },
    }),
  );

describe("the Highlights page the owner reads", () => {
  const page = reactPage();

  async function opened() {
    const { form, close } = await drawnHook(page, () => useHighlightsPage(NO_FILTERS));

    onTestFinished(close);

    return {
      form,
      listed: () => {
        const { state } = form();

        return state.status === "ready" ? state.entries.map(({ id }) => id) : [];
      },
    };
  }

  it("offers the next page again when a failed read ended the first try", async (t) => {
    const answer = answering(t, () => pageOf(2, "second"));
    const { form, listed } = await opened();

    await until(() => listed().length === 1);
    answer(() => Promise.reject(new Error("offline")));
    assert.equal(form().loadMore(), true);
    await until(() => {
      const { state } = form();

      return state.status === "ready" && state.more === "failed";
    });
    assert.deepEqual(listed(), [2]);

    const asked: Array<string> = [];

    answer((path) => {
      asked.push(path);

      return pageOf(1, null);
    });
    assert.equal(form().loadMore(), true, "the button works again");
    await until(() => listed().length === 2);

    assert.deepEqual(listed(), [2, 1]);
    assert.deepEqual(
      asked.map((path) => path.endsWith("cursor=second")),
      [true],
    );
  });

  it("adds each further page once, in order, until no page is left", async (t) => {
    answering(t, (path) => {
      if (path.endsWith("cursor=third")) return pageOf(1, null);

      return path.endsWith("cursor=second") ? pageOf(2, "third") : pageOf(3, "second");
    });

    const { form, listed } = await opened();

    await until(() => listed().length === 1);
    form().loadMore();
    await until(() => listed().length === 2);
    form().loadMore();
    await until(() => listed().length === 3);

    assert.deepEqual(listed(), [3, 2, 1]);
    assert.equal(form().loadMore(), false, "no page is left");
  });
});
