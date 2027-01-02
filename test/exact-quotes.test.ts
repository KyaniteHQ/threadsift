import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { codePointCount } from "../src/core/contract/code-points.ts";
import type { CommentNode } from "../src/core/contract/comment-node.ts";
import { exactQuotes } from "../src/core/contract/exact-quotes.ts";
import type { Highlight } from "../src/core/contract/highlight-contract.ts";
import type { Source } from "../src/core/contract/item-contract.ts";
import { ItemListResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { projectText } from "../src/core/contract/text-projection.ts";
import { exactSelector } from "../web/src/reader/use-exact-quotes.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { notesOf } from "./file-store-fixtures.ts";
import { selectorIn } from "./highlight-selector.ts";
import { container, indexed, storedItem } from "./reading-fixtures.ts";
import { entryOf } from "./zip-fixtures.ts";
import { readStoredZip } from "./zip-read.ts";

const SET = String.raw`$\{\beta_t \in (0, 1)\}_{t=1}^T$`;

const SHOWN = "${\\beta_t \\in (0, 1)}_{t=1}^T$";

const COMMENT: CommentNode = {
  kind: "comment",
  id: "reply",
  parentId: null,
  depth: 0,
  author: "ada",
  byAuthor: false,
  body: `I say ${SET}.`,
  postedAt: null,
};

const QUOTES: ReadonlyArray<
  readonly [what: string, source: Source, text: string, passage: string, exact: string]
> = [
  [
    "a formula and the words around it",
    "article",
    `🦊 Let ${SET} be.`,
    `Let ${SHOWN} be`,
    `Let ${SET} be`,
  ],
  [
    "a part of two formulas",
    "article",
    String.raw`Let $\{a_1\}$ be, so $\{b_1\}$ holds.`,
    "a_1}$ be, so ${b_1",
    "a_1}$ be, so ${b_1",
  ],
  [
    "prices",
    "article",
    String.raw`It costs $5 and $10, \_or\_ $20.`,
    "$5 and $10, _or_ $20",
    "$5 and $10, _or_ $20",
  ],
  [
    "a block and a formula after it",
    "article",
    "Before $a$:\n\n> $$\n> \\{x_1 \\\\\n> y_2\\}\n> $$\n\nThen $\\{b\\}$.",
    "$$ {x_1 \\ y_2} $$\nThen ${b}$",
    "$$ \\{x_1 \\\\ y_2\\} $$\nThen $\\{b\\}$",
  ],
  ["a post on X", "x", String.raw`I hold $TSLA and $\{a\}$.`, "$TSLA and ${a}$", "$TSLA and ${a}$"],
];

const noteText = (zip: ReadonlyMap<string, Uint8Array>, id: number): string => {
  const [name = ""] = notesOf(zip, id);

  return new TextDecoder().decode(entryOf(zip, name));
};

describe("the exact words of a passage with a formula", () => {
  it.for(QUOTES)("are shown for %s", ([, source, postText, passage, exact]) => {
    const text = projectText(postText);
    const quote = exactQuotes({ source, postText, comments: [] });

    assert.equal(quote(null, passage, selectorIn(text, passage).hint), exact);
  });

  it("stand in the quote of a Highlight and in the words beside it", () => {
    const postText = `Let $\\{a\\}$ be 🦊 in $\\{b\\}$ and $\\{c\\}$.`;
    const shown = "${b}$";
    const start = codePointCount("Let ${a}$ be 🦊 in ");
    const exactQuote = exactQuotes({ source: "article", postText, comments: [] });
    const highlight: Highlight = {
      id: 1,
      target: { kind: "post" },
      selector: { exact: shown, prefix: "Let ${a}$ be 🦊 in ", suffix: " and ${c}$." },
      note: { body: null, revision: 0 },
      status: "attached",
      start,
    };

    assert.deepEqual(exactSelector(exactQuote, highlight), {
      exact: String.raw`$\{b\}$`,
      prefix: String.raw`Let $\{a\}$ be 🦊 in `,
      suffix: String.raw` and $\{c\}$.`,
    });
  });

  it("come from the comment, and stay as saved when the place is unknown or no longer holds them", () => {
    const quote = exactQuotes({ source: "x", postText: "Words.", comments: [COMMENT] });
    const start = codePointCount("I say ");

    assert.equal(quote("reply", SHOWN, start), SET);
    assert.equal(quote("reply", SHOWN, start + 1), SHOWN);
    assert.equal(quote("reply", SHOWN, null), SHOWN);
    assert.equal(quote("other", SHOWN, start), SHOWN);
  });

  it("stand in a search and in the note of an Export, and the saved Highlight stays", async (t) => {
    const { instance } = await container(t);
    const postText = `Let ${SET} be the variance.`;
    const id = await storedItem(instance.core.db, { title: "Noise", postText });
    const { highlights } = await instance.detail(id);
    const selector = selectorIn(projectText(postText), `Let ${SHOWN} be`);

    await indexed(instance);

    const kept = await instance.send("POST", `/api/items/${String(id)}/highlights`, {
      target: { kind: "post" },
      revision: highlights.revisions.post,
      selector,
    });

    assert.equal(kept.status, 201);

    const { items } = await instance.read(
      "GET",
      "/api/v1/items?q=variance",
      ItemListResponseSchema,
    );
    const zip = readStoredZip(await exportedZip(instance));
    const after = await instance.detail(id);

    assert.deepEqual(
      items.map(({ match }) => match?.text),
      [String.raw`…\in (0, 1)\}_{t=1}^T$ be the variance.`],
    );
    assert.ok(
      noteText(zip, id).includes(String.raw`> Let \$\\{\\beta\_t \\in (0, 1)\\}\_{t=1}^T$ be`),
    );
    assert.equal(after.highlights.items.at(0)?.selector.exact, selector.exact);
  });
});
