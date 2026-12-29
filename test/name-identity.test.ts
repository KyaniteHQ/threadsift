import assert from "node:assert/strict";

import { it } from "vitest";

import { catalogKey } from "../src/core/contract/catalog-key.ts";
import { DigestSchema } from "../src/core/contract/digest-schema.ts";
import { DIGEST_TASK } from "../src/features/digest/core/digest-task.ts";

const BLOCK = 0x1_00;

const BLOCKS = 0x11_00;

const UNSEEN = /\p{Default_Ignorable_Code_Point}/u;

const UNASSIGNED = /\p{Cn}/u;

const READ_BY = {
  "a save": DigestSchema.shape,
  "the answer of a digest task": DIGEST_TASK.schema.shape,
} as const;

const byBlock = (kind: Readonly<RegExp>) =>
  Array.from({ length: BLOCKS }, (_, block) =>
    Array.from({ length: BLOCK }, (__, at) => String.fromCodePoint(block * BLOCK + at)).filter(
      (character) => kind.test(character),
    ),
  );

const shown = (character: string) => `U+${(character.codePointAt(0) ?? 0).toString(16)}`;

const keptOf = (characters: ReadonlyArray<string>) =>
  Object.entries(READ_BY).flatMap(([reader, { topic, tags }]) => {
    const read = (name: string) => [
      topic.safeParse(name).data,
      ...(tags.safeParse([name]).data ?? []),
    ];

    assert.deepEqual(read("a-b-c"), ["a-b-c", "a-b-c"]);

    return characters.flatMap((character) =>
      read(`a${character}b${character}c`).some((text) => text?.includes(character) === true)
        ? [`${reader} keeps ${shown(character)}`]
        : [],
    );
  });

it("keeps no character in a name that nobody sees", () => {
  const unseen = byBlock(UNSEEN).flat();

  assert.ok(unseen.length > 0);
  assert.deepEqual(keptOf(unseen), []);
});

it("keeps no character in a name that a later Unicode release can give another key", () => {
  const unassigned = byBlock(UNASSIGNED).flatMap((characters) => characters.slice(0, 1));

  assert.ok(unassigned.length > 0);
  assert.deepEqual(keptOf(unassigned), []);
});

it.each([
  ["Straße", "STRASSE"],
  ["İstanbul", "Istanbul"],
])("gives %s and %s one key", (one, other) => {
  assert.equal(catalogKey(one), catalogKey(other));
});
