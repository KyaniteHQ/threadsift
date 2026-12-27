import assert from "node:assert/strict";

import { it } from "vitest";
import { z } from "zod";

import { catalogKey } from "../src/core/contract/catalog-key.ts";
import { READABLE_TEXT } from "../src/core/contract/digest-text.ts";

const NAMES = [
  "Istanbul",
  "Straße",
  "ΟΔΟΣ",
  "Café au lait",
  "Ｆｕｌｌ width",
  "한국어",
  "naïve Bayes",
];

const SAME_LOOK: ReadonlyArray<(name: string) => string> = [
  (name) => name.toUpperCase(),
  (name) => name.toLowerCase(),
  (name) => name.normalize("NFD"),
  (name) => name.normalize("NFKC"),
  (name) => "  " + name.replaceAll(" ", "\u00A0 ") + "\n",
  ...["\u00AD", "\u200B", "\u200D", "\u2060", "\uFE0F", "\uFEFF", "\u{E0020}"].map(
    (unseen) => (name: string) => name.slice(0, 2) + unseen + name.slice(2) + unseen,
  ),
];

const codePointsOf = (text: string) =>
  Array.from(text, (character) => "U+" + (character.codePointAt(0) ?? 0).toString(16)).join(" ");

const keyOf = (name: string) => catalogKey(READABLE_TEXT.topic.parse(name));

const tagKeyOf = (name: string) => catalogKey(READABLE_TEXT.tags.parse([name])[0] ?? "");

it("gives names of a Topic or a Tag that look the same one key", () => {
  const faults: Array<string> = [];

  for (const name of [...NAMES, "İstanbul"]) {
    for (const change of SAME_LOOK) {
      const form = change(name);

      if (keyOf(form) !== keyOf(name) || tagKeyOf(form) !== keyOf(name)) {
        faults.push(name + " and " + codePointsOf(form) + " have different keys");
      }
    }
  }

  assert.deepEqual(faults, []);
  assert.equal(keyOf("İstanbul"), keyOf("Istanbul"));
});

it("keeps no character in a name that a later Unicode release can give another key", () => {
  const unassigned = Array.from({ length: 0x11_00 }, (_, block) =>
    Array.from({ length: 0x1_00 }, (__, at) => String.fromCodePoint(block * 0x1_00 + at)).find(
      (character) => /\p{Cn}/u.test(character),
    ),
  ).flatMap((character) => character ?? []);
  const kept = unassigned.filter(
    (character) =>
      READABLE_TEXT.topic.safeParse(`ab${character}c`).data?.includes(character) === true ||
      READABLE_TEXT.tags.safeParse([`ab${character}c`]).data?.[0]?.includes(character) === true,
  );

  assert.ok(unassigned.length > 0);
  assert.deepEqual(
    kept.map((character) => codePointsOf(character)),
    [],
  );
});

it("reads a comment id in any letter case as one id, through every schema of a comment id", async () => {
  const commentIds = await import("../src/core/contract/comment-id.ts");
  const readings = Object.entries(commentIds).flatMap(([name, schema]) =>
    schema instanceof z.ZodType
      ? ["KX7z9", "T1_KX7z9"].map((id) => {
          const [sent, lower] = [schema.safeParse(id), schema.safeParse(id.toLowerCase())];

          return { name, id, sent: sent.data, lower: lower.data };
        })
      : [],
  );

  assert.ok(readings.length > 0);
  assert.deepEqual(
    readings.map(({ name, id, sent }) => ({ name, id, read: sent })),
    readings.map(({ name, id, lower }) => ({ name, id, read: lower })),
  );
});
