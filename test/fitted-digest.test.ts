import assert from "node:assert/strict";

import { it } from "vitest";

import { AI_INPUT_BYTES } from "../src/core/contract/ai-contract.ts";
import type { FromComment } from "../src/core/contract/digest-schema.ts";
import { fittedDigest, postSize } from "../src/features/digest/core/fitted-digest.ts";

const LONG_POST = "A word of a long post. ".repeat(100);
const SHORT_POST = "Kısa bir gönderi.";
const LINE_MAX = 200;
const POINT = "A point that says something";

const points = (count: number) => Array.from({ length: count }, (_, at) => `Point ${String(at)}`);

const line = (comment: string, text: string): FromComment => ({ comment, text });

interface Case {
  readonly name: string;
  readonly postText?: string | null;
  readonly inReadingLanguage?: boolean;
  readonly sent: ReadonlyArray<string>;
  readonly kept: ReadonlyArray<string>;
}

const POINTS: ReadonlyArray<Case> = [
  { name: "keeps the first five", sent: points(7), kept: points(5) },
  { name: "trims a point", sent: [`  ${POINT}\n`], kept: [POINT] },
  {
    name: "drops an empty point and one of more than 200 characters",
    sent: ["", " ", "\u{1F600}".repeat(LINE_MAX), "x".repeat(LINE_MAX + 1), POINT],
    kept: ["\u{1F600}".repeat(LINE_MAX), POINT],
  },
  { name: "drops all of a post without text", postText: null, sent: [POINT], kept: [] },
  { name: "drops all of a short post", postText: SHORT_POST, sent: ["Kısa"], kept: [] },
  {
    name: "keeps one point of a short post in another language, however long it is",
    postText: SHORT_POST,
    inReadingLanguage: false,
    sent: ["A short post, in more words than it has", POINT],
    kept: ["A short post, in more words than it has"],
  },
  {
    name: "drops the points that make a Digest as long as the post",
    postText: "w".repeat(600),
    sent: points(3).map((point) => point.padEnd(LINE_MAX, ".")),
    kept: points(2).map((point) => point.padEnd(LINE_MAX, ".")),
  },
];

it.each(POINTS)(
  "Key points: $name",
  ({ postText = LONG_POST, inReadingLanguage = true, sent, kept }) => {
    const post = postSize(postText);
    const sentDigest = { keyPoints: sent, fromComments: [] };

    assert.deepEqual(
      fittedDigest(sentDigest, { post, inReadingLanguage, comments: new Map() }).lines.keyPoints,
      kept,
    );
  },
);

it("keeps the first three comments that it knows, each with its first line shorter than the comment", () => {
  const comments = new Map([
    ["1", 100],
    ["2", 12],
    ["3", 100],
    ["4", 100],
    ["5", 100],
  ]);
  const sent = [
    line("unknown", "Of a comment that was not sent"),
    line("2", "As long as it"),
    line("1", " One "),
    line("1", "One again"),
    line("3", "x".repeat(LINE_MAX + 1)),
    line("3", "Three"),
    line("4", "Four"),
    line("5", "Five"),
  ];

  const { chosen, lines } = fittedDigest(
    { keyPoints: [], fromComments: sent },
    {
      post: { characters: AI_INPUT_BYTES, bytes: AI_INPUT_BYTES },
      inReadingLanguage: true,
      comments,
    },
  );

  assert.deepEqual(
    { chosen, fromComments: lines.fromComments },
    { chosen: ["2", "1", "3"], fromComments: [line("1", "One"), line("3", "Three")] },
  );
});
