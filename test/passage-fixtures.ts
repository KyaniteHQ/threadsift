import assert from "node:assert/strict";

import { HighlightResponseSchema } from "../src/core/contract/highlight-contract.ts";
import { NoteResponseSchema } from "../src/core/contract/note-contract.ts";
import { selectorIn } from "./highlight-selector.ts";
import type { Instance } from "./instance.ts";

const BEFORE = "A long sentence that comes before the passage and fills the stored context. ";

const AFTER = " A long sentence that comes after the passage and fills the stored context.";

export const textHolding = (passage: string): string => `${BEFORE}${passage}${AFTER}`;

export async function keepPassage(
  instance: Instance,
  itemId: number,
  passage: string,
  from = 0,
): Promise<number> {
  const reader = await instance.detail(itemId);

  const created = await instance.send("POST", `/api/items/${String(itemId)}/highlights`, {
    target: { kind: "post" },
    revision: reader.highlights.revisions.post,
    selector: selectorIn(reader.postText ?? "", passage, from),
  });

  assert.equal(created.status, 201, created.body);

  const { highlight } = HighlightResponseSchema.parse(JSON.parse(created.body));

  return highlight.id;
}

export const highlightPath = (itemId: number, highlightId: number): string =>
  `/api/items/${String(itemId)}/highlights/${String(highlightId)}`;

export async function notePassage(
  instance: Instance,
  path: string,
  body: string,
  revision = 0,
): Promise<void> {
  await instance.read("PUT", `${path}/note`, NoteResponseSchema, { body, revision });
}
