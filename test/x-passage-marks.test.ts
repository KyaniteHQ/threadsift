import assert from "node:assert/strict";

import { it } from "vitest";

import { codePointCount, unitIndexAt } from "../src/core/contract/code-points.ts";
import { projectSources } from "../src/core/contract/text-projection.ts";
import { heldOutside } from "../src/features/x/core/x-passage-highlights.ts";
import { passageCut } from "../src/features/x/core/x-passage.ts";

const SEPARATOR = "\n\n";

interface Mark {
  readonly exact: string;
  readonly nth?: number;
}

interface Case {
  readonly name: string;
  readonly posts: readonly [string, string, string];
  readonly marks: ReadonlyArray<Mark>;
  readonly left: ReadonlyArray<readonly [string, number | null]>;
}

function placeOf(text: string, { exact, nth = 0 }: Mark): number {
  let from = text.indexOf(exact);

  for (let passed = 0; passed < nth; passed += 1) from = text.indexOf(exact, from + 1);

  assert.notEqual(from, -1, exact);

  return codePointCount(text.slice(0, from));
}

const CASES: ReadonlyArray<Case> = [
  {
    name: "plain paragraphs separated by blank lines",
    posts: ["Café.\n\n\n東京.", "Gone words.", "More words in a follow-up."],
    marks: [{ exact: "東京" }, { exact: "Gone words" }, { exact: "More words" }],
    left: [
      ["東京", 0],
      ["More words", 0],
    ],
  },
  {
    name: "a horizontal rule between paragraphs",
    posts: ["First words.\n\n---\n\nMore words.", "Gone words.", "Last words."],
    marks: [{ exact: "More words" }, { exact: "Last words" }],
    left: [
      ["More words", 0],
      ["Last words", 0],
    ],
  },
  {
    name: "a numbered list after a paragraph",
    posts: ["First words.\n\n1. First entry.", "Gone words.", "Last words."],
    marks: [{ exact: "First entry" }, { exact: "Last words" }],
    left: [
      ["First entry", 0],
      ["Last words", 0],
    ],
  },
  {
    name: "a footnote of the post that stays",
    posts: ["First words.[^a]\n\n[^a]: Its own note.", "Gone words.", "Last words."],
    marks: [
      { exact: "First words" },
      { exact: "Gone words" },
      { exact: "Last words" },
      { exact: "Its own note" },
    ],
    left: [
      ["First words", 0],
      ["Last words", 0],
      ["Its own note", 0],
    ],
  },
  {
    name: "a footnote of the post that goes",
    posts: ["First words.", "Gone words.[^b]\n\n[^b]: A gone note.", "Last words."],
    marks: [{ exact: "First words" }, { exact: "A gone note" }, { exact: "Last words" }],
    left: [
      ["First words", 0],
      ["Last words", 0],
    ],
  },
  {
    name: "the same words in all three posts, beside a footnote",
    posts: ["Same words.[^a]\n\n[^a]: A note.", "Same words.", "Same words."],
    marks: [
      { exact: "Same words" },
      { exact: "Same words", nth: 1 },
      { exact: "Same words", nth: 2 },
    ],
    left: [
      ["Same words", 0],
      ["Same words", 1],
    ],
  },
  {
    name: "a link reference that only the gone post defined",
    posts: [
      "Before it. See [the guide][g] today.",
      "[g]: https://example.com/guide",
      "Last words.",
    ],
    marks: [{ exact: "Before it" }, { exact: "the guide" }, { exact: "Last words" }],
    left: [
      ["Before it", 0],
      ["the guide", null],
      ["Last words", 0],
    ],
  },
];

const HELD = {
  itemId: 1,
  commentId: null,
  prefix: "",
  suffix: "",
  hint: 0,
  status: "attached",
  createdAt: 1,
  note: null,
  noteRevision: 0,
} as const;

it.each(CASES)("keeps the Highlights outside a gone post with $name", ({ posts, marks, left }) => {
  const text = posts.join(SEPARATOR);
  const [first, gone] = posts;
  const starts = [0, first.length + 2, first.length + gone.length + 4];
  const cut = passageCut(
    text,
    posts.map((post, at) => ({
      id: String(at),
      role: at === 0 ? ("post" as const) : ("follow-up" as const),
      start: codePointCount(text.slice(0, starts[at])),
      length: codePointCount(post),
    })),
    new Set(["1"]),
  );

  assert.ok(cut !== null);

  const before = projectSources(text).text;
  const after = projectSources(cut.text).text;
  const { kept, projection } = heldOutside(
    cut,
    marks.map((mark, id) => ({ ...HELD, id, exact: mark.exact, start: placeOf(before, mark) })),
  );

  assert.equal(projection, after);
  assert.deepEqual(
    kept.map(({ exact, start }) => [exact, start]),
    left.map(([exact, nth]) => [exact, nth === null ? null : placeOf(after, { exact, nth })]),
  );

  for (const { exact, start } of kept) {
    if (start !== null) assert.ok(after.startsWith(exact, unitIndexAt(after, start) ?? -1));
  }
});
