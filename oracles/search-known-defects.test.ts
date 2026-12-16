/* oxlint-disable typescript/prefer-readonly-parameter-types -- The helpers take the test Instance, a class that cannot be deeply readonly. */
import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { Instance } from "../test/instance.ts";
import { inOrder, paste } from "../test/library-fixtures.ts";

const ListSchema = z.object({ items: z.array(z.object({ id: z.number() })) });

const LIMIT = 200;

const QUERIES = [
  { name: "198 letters and one supplementary character", query: `${"a".repeat(198)}\u{1F600}` },
  { name: "199 letters and one supplementary character", query: `${"a".repeat(199)}\u{1F600}` },
  { name: "101 supplementary letters", query: "\u{10400}".repeat(101) },
  { name: "200 letters and one supplementary character", query: `${"a".repeat(200)}\u{1F600}` },
];

const LETTERS = [
  ["\u{1C80}", "в"],
  ["\u{1C81}", "д"],
  ["\u{1C82}", "о"],
  ["\u{1C83}", "с"],
  ["\u{1C84}", "т"],
  ["\u{1C85}", "т"],
  ["\u{1C86}", "ъ"],
  ["\u{1C87}", "ѣ"],
  ["\u{1C88}", "ꙋ"],
  ["ŉ", "ʼn"],
] as const;

const CHANGED =
  "The known defect changed. Update the Search entry of docs/architecture/open-items-and-unverified-claims.md and this test.";

const statusOf = async (instance: Instance, query: string): Promise<number> =>
  (await instance.send("GET", `/api/items?q=${encodeURIComponent(query)}`)).status;

async function queriesTheLawAnswersOtherwise(
  instance: Instance,
): Promise<ReadonlyArray<{ readonly name: string; readonly status: number }>> {
  const answered = await Promise.all(
    QUERIES.map(async ({ name, query }) => ({
      name,
      owed: query.length <= LIMIT ? 200 : 400,
      status: await statusOf(instance, query),
    })),
  );

  return answered
    .filter(({ owed, status }) => owed !== status)
    .map(({ name, status }) => ({ name, status }));
}

async function lettersThatFindOtherItemsInOtherCases(
  instance: Instance,
): Promise<ReadonlyArray<string>> {
  const words = new Map<number, string>();

  await inOrder(LETTERS.flat(), async (word) => {
    const id = await paste(instance, `known-${String(words.size)}`, {
      title: word,
      pageTitle: "A page",
    });

    words.set(id, word);
  });

  const found = async (query: string): Promise<ReadonlyArray<string>> => {
    const { items } = await instance.read(
      "GET",
      `/api/items?q=${encodeURIComponent(query)}`,
      ListSchema,
    );

    return items.map(({ id }) => words.get(id) ?? "").toSorted();
  };

  const apart: Array<string> = [];

  await inOrder(LETTERS, async ([letter]) => {
    const typed = await found(letter);
    const same =
      JSON.stringify(await found(letter.toUpperCase())) === JSON.stringify(typed) &&
      JSON.stringify(await found(letter.toLowerCase())) === JSON.stringify(typed);

    if (!same) apart.push(letter);
  });

  return apart;
}

describe("known defects of the search laws, kept until the owner decides", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(async () => {
    await instance.close();
  });

  it("known defect: the Item list counts a query in code points where the status law counts UTF-16 units", async () => {
    assert.deepEqual(
      await queriesTheLawAnswersOtherwise(instance),
      [
        { name: "199 letters and one supplementary character", status: 200 },
        { name: "101 supplementary letters", status: 200 },
      ],
      CHANGED,
    );
  });

  it("known defect: a small letter that the tokenizer does not fold finds other Items than its capital", async () => {
    assert.deepEqual(
      await lettersThatFindOtherItemsInOtherCases(instance),
      LETTERS.map(([letter]) => letter),
      CHANGED,
    );
  });
});
