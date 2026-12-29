import assert from "node:assert/strict";

import { HighlightResponseSchema } from "../src/core/contract/highlight-contract.ts";
import { selectorIn } from "./highlight-selector.ts";
import type { Instance } from "./instance.ts";

const BEFORE = "A long sentence that comes before the passage and fills the stored context. ";

const AFTER = " A long sentence that comes after the passage and fills the stored context.";

export const textHolding = (passage: string): string => `${BEFORE}${passage}${AFTER}`;

export async function keepPassage(
  instance: Instance,
  itemId: number,
  passage: string,
): Promise<number> {
  const reader = await instance.detail(itemId);

  const created = await instance.send("POST", `/api/items/${String(itemId)}/highlights`, {
    target: { kind: "post" },
    revision: reader.highlights.revisions.post,
    selector: selectorIn(reader.postText ?? "", passage),
  });

  assert.equal(created.status, 201, created.body);

  const { highlight } = HighlightResponseSchema.parse(JSON.parse(created.body));

  return highlight.id;
}
