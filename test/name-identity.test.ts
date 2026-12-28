import assert from "node:assert/strict";

import { it } from "vitest";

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

const inEachBlock = (kind: Readonly<RegExp>) =>
  Array.from({ length: BLOCKS }, (_, block) =>
    Array.from({ length: BLOCK }, (__, at) => String.fromCodePoint(block * BLOCK + at)).find(
      (character) => kind.test(character),
    ),
  ).flatMap((character) => character ?? []);

const shown = (character: string) => `U+${(character.codePointAt(0) ?? 0).toString(16)}`;

const keptOf = (characters: ReadonlyArray<string>) =>
  Object.entries(READ_BY).flatMap(([reader, { topic, tags }]) =>
    characters.flatMap((character) => {
      const name = `ab${character}c`;
      const read = [topic.safeParse(name).data, ...(tags.safeParse([name]).data ?? [])];

      return read.some((text) => text?.includes(character) === true)
        ? [`${reader} keeps ${shown(character)}`]
        : [];
    }),
  );

it("keeps no character in a name that nobody sees", () => {
  const unseen = inEachBlock(UNSEEN);

  assert.ok(unseen.length > 0);
  assert.deepEqual(keptOf(unseen), []);
});

it("keeps no character in a name that a later Unicode release can give another key", () => {
  const unassigned = inEachBlock(UNASSIGNED);

  assert.ok(unassigned.length > 0);
  assert.deepEqual(keptOf(unassigned), []);
});
