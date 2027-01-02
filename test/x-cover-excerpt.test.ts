import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { ItemListResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { coverExcerptOfPair } from "../src/features/item/core/cover-excerpt.ts";
import { getListedItem } from "../src/features/item/core/item-selection.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { container, storedItem } from "./reading-fixtures.ts";
import { digestOf } from "./x-intake-bodies.ts";
import { xAddressOf } from "./x-intake-fixtures.ts";
import { reportedGone } from "./x-lease-apply.ts";
import { xClient } from "./x-thread-client.ts";
import { thread, withQuote } from "./x-thread-fixtures.ts";

describe("the cover of an X Item shows the post's own words and leaves out the Quote chain", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("stops before a quoted post, and at the line that says quoted posts were not saved once X reports that post gone", async () => {
    const id = "1000000000000000122";
    const quoted = "1000000000000000121";
    const own = "The post's own words, before the quote.";
    const { id: itemId } = await xClient(instance).saved({
      url: xAddressOf(id),
      content: JSON.stringify(
        withQuote(thread([], { id, text: own }), quoted, "The quoted words.", null),
      ),
      digest: digestOf(),
    });
    const excerpt = async () => (await getListedItem(instance.core.db, itemId))?.excerpt;

    await instance.settledItem(itemId);
    assert.equal(await excerpt(), own);

    assert.deepEqual(await reportedGone(instance, quoted), {
      kind: "applied",
      removed: 1,
      refreshed: 0,
    });
    assert.equal(
      (await instance.detail(itemId)).postText,
      `${own}\n\n> Quoted posts were not saved.`,
    );
    assert.equal(await excerpt(), own);
  });
});

it("the cover of a repository keeps the words around a <br> apart", async (t) => {
  const { instance } = await container(t);

  await storedItem(instance.core.db, {
    source: "github",
    kind: "github-repo",
    postText: "# Tool<br>A short line<br/>and <b>more</b>",
  });

  const { items } = await instance.read("GET", "/api/v1/items", ItemListResponseSchema);

  assert.equal(items[0]?.excerpt, "Tool A short line and more");
});

it("the cover keeps the meaning of raised words and shows the words of a drawing", async (t) => {
  const { instance } = await container(t);

  await storedItem(instance.core.db, {
    source: "github",
    kind: "github-repo",
    postText:
      "10<sup>36</sup> and 2<SUP class='a'>*(1/2)*</SUP>, x<sup>2k</sup>, H<sub>2</sub>O, the 1<sup>st</sup><sup>[3]</sup> <svg><title>A map</title><desc>Two roads</desc><g><text>No</text></g></svg><sup>open",
  });

  const { items } = await instance.read("GET", "/api/v1/items", ItemListResponseSchema);

  assert.equal(items[0]?.excerpt, "10³⁶ and 2^(1/2), x^(2k), H₂O, the 1st[3] A map: Two roadsopen");
});

it("the cover of emphasis nested around drawings takes no longer with each level", () => {
  const depth = 30;
  const text = `${"<svg> *a ".repeat(depth)}x${" a* </svg>".repeat(depth)}`;
  const excerpt = coverExcerptOfPair(JSON.stringify(["github-repo", text])) ?? "";

  assert.equal(excerpt.split("a").length - 1, 2 * depth);
});

it.for([
  [
    "github-repo",
    "Let $\\{\\beta_t\\}_{t=1}^T +\nx$ be.",
    String.raw`Let $\{\beta_t\}_{t=1}^T + x$ be.`,
  ],
  [
    "article",
    "We define\n$$\n\\{\\beta_t\\}_{t=1}^T\n$$",
    "We define\n$$ \\{\\beta_t\\}_{t=1}^T $$",
  ],
  ["article", String.raw`Let $\{a\}  + b$ be.`, String.raw`Let $\{a\} + b$ be.`],
  ["article", "Write `${a}$` for the set $\\{a\\}$.", "Write ${a}$ for the set $\\{a\\}$."],
  ["article", "# The set $\\{x\\}$\n\nA group ${x}$ stays.", "A group ${x}$ stays."],
  [
    "article",
    String.raw`A *$\{a\}$* and **$b_1$, $c_1$**.`,
    String.raw`A $\{a\}$ and $b_1$, $c_1$.`,
  ],
  ["article", String.raw`It costs $5 and $10, \_or\_ $20.`, "It costs $5 and $10, _or_ $20."],
  ["x-post", String.raw`I hold $TSLA and $\{a\}$.`, "I hold $TSLA and ${a}$."],
] as const)("the cover of %s shows each formula exactly: %s", ([kind, source, shown]) => {
  assert.equal(coverExcerptOfPair(JSON.stringify([kind, source])), shown);
});
