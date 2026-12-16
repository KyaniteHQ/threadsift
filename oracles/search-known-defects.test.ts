/* oxlint-disable typescript/prefer-readonly-parameter-types -- The helpers take the test Instance, a class that cannot be deeply readonly. */
import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { Instance } from "../test/instance.ts";
import { inOrder, paste } from "../test/library-fixtures.ts";
import { caseVariants, excludedFromCaseLaw, owedStatus } from "./search-laws.ts";

const ListSchema = z.object({ items: z.array(z.object({ id: z.number() })) });

const CHANGED =
  "The known defect changed, or the law that states it did. Update the Search entry of docs/architecture/open-items-and-unverified-claims.md and this test.";

const ids = async (instance: Instance, query: string): Promise<ReadonlyArray<number>> => {
  const { items } = await instance.read(
    "GET",
    `/api/items?q=${encodeURIComponent(query)}`,
    ListSchema,
  );

  return items.map(({ id }) => id).toSorted((one, other) => one - other);
};

const statusOf = (instance: Instance, query: string) =>
  instance.send("GET", `/api/items?q=${encodeURIComponent(query)}`);

const OVER_LIMIT = `${"a".repeat(200)}\u{1F600}`;

const QUERIES = [
  { name: "198 letters and one supplementary character", query: `${"a".repeat(198)}\u{1F600}` },
  { name: "199 letters and one supplementary character", query: `${"a".repeat(199)}\u{1F600}` },
  { name: "101 supplementary letters", query: "\u{10400}".repeat(101) },
  { name: "200 letters and one supplementary character", query: OVER_LIMIT },
];

const PINNED_STATUSES = [
  { name: "198 letters and one supplementary character", owed: 200, status: 200 },
  { name: "199 letters and one supplementary character", owed: 400, status: 200 },
  { name: "101 supplementary letters", owed: 400, status: 200 },
  { name: "200 letters and one supplementary character", owed: 400, status: 400 },
];

function statusRows(instance: Instance) {
  return Promise.all(
    QUERIES.map(async ({ name, query }) => ({
      name,
      owed: owedStatus(query),
      status: (await statusOf(instance, query)).status,
    })),
  );
}

describe("known defect: the Item list counts a query in code points where the status law counts UTF-16 units", () => {
  let instance: Instance;
  let itemId: number;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    itemId = await paste(instance, "known-status", { title: "ab", pageTitle: "A page" });
  });

  afterAll(async () => {
    await instance.close();
  });

  it("holds the one settled Item the status law names", async () => {
    assert.deepEqual(await ids(instance, ""), [itemId]);
    assert.deepEqual(await ids(instance, "ab"), [itemId]);
  });

  it("answers as the product does today", async () => {
    assert.deepEqual(await statusRows(instance), PINNED_STATUSES, CHANGED);
  });

  it("refuses the longest query because of the length of q", async () => {
    const refused = await statusOf(instance, OVER_LIMIT);

    assert.equal(refused.status, 400);
    assert.match(refused.body, /\bq\b/u);
    assert.match(refused.body, /\b200\b/u);
  });
});

const PINNED_LETTERS = [
  "\u{1C80}",
  "\u{1C81}",
  "\u{1C82}",
  "\u{1C83}",
  "\u{1C84}",
  "\u{1C85}",
  "\u{1C86}",
  "\u{1C87}",
  "\u{1C88}",
  "ŉ",
];

const counterpartOf = (letter: string): string => letter.toUpperCase().toLowerCase();

const SPELLINGS = [...new Set(PINNED_LETTERS.flatMap((letter) => [letter, counterpartOf(letter)]))];

interface Found {
  readonly letter: string;
  readonly typed: ReadonlyArray<number>;
  readonly capitals: ReadonlyArray<number>;
  readonly small: ReadonlyArray<number>;
}

async function pasteSpellings(instance: Instance): Promise<ReadonlyMap<string, number>> {
  const pasted = new Map<string, number>();

  await inOrder(SPELLINGS, async (spelling) => {
    pasted.set(
      spelling,
      await paste(instance, `known-${String(pasted.size)}`, {
        title: spelling,
        pageTitle: "A page",
      }),
    );
  });

  return pasted;
}

async function searchLetters(instance: Instance): Promise<ReadonlyArray<Found>> {
  const found: Array<Found> = [];

  await inOrder(PINNED_LETTERS, async (letter) => {
    const variants = caseVariants(letter);
    const typed = await ids(instance, variants.typed);
    const capitals = await ids(instance, variants.capitals);
    const small = await ids(instance, variants.small);

    found.push({ letter, typed, capitals, small });
  });

  return found;
}

const expectedFor = (pasted: ReadonlyMap<string, number>): ReadonlyArray<Found> =>
  PINNED_LETTERS.map((letter) => ({
    letter,
    typed: [pasted.get(letter) ?? -1],
    capitals: [pasted.get(counterpartOf(letter)) ?? -1],
    small: [pasted.get(letter) ?? -1],
  }));

describe("known defect: a small letter that the tokenizer does not fold finds other Items than its capital", () => {
  let instance: Instance;
  let pasted: ReadonlyMap<string, number>;
  let found: ReadonlyArray<Found>;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    pasted = await pasteSpellings(instance);
    found = await searchLetters(instance);
  });

  afterAll(async () => {
    await instance.close();
  });

  it("exercises the nine Cyrillic small letters and ŉ, each with its own Item", () => {
    const nine = Array.from({ length: 9 }, (_, at) => String.fromCodePoint(0x1c_80 + at));

    assert.deepEqual(
      found.map(({ letter }) => letter),
      [...nine, "ŉ"],
    );
    assert.equal(pasted.size, SPELLINGS.length);
    assert.equal(new Set(pasted.values()).size, SPELLINGS.length);
  });

  it("lies inside the domain of the case law", () => {
    assert.deepEqual(
      PINNED_LETTERS.filter((letter) => excludedFromCaseLaw(letter)),
      [],
      CHANGED,
    );
  });

  it("finds the exact Items today: its own spelling typed or small, its counterpart in capitals", () => {
    assert.deepEqual(found, expectedFor(pasted), CHANGED);
  });
});
