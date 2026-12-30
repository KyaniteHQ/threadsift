import { expect } from "@playwright/test";
import type { APIRequestContext, Page } from "@playwright/test";
import type { ZodType } from "zod";

import {
  ItemDetailResponseSchema,
  ItemResponseSchema,
  SavedItemResponseSchema,
} from "../src/core/contract/item-route-wire.ts";
import type { SaveItemInput } from "../src/core/contract/save-wire.ts";
import { libraryHeader } from "./library-header.ts";

export const ARTICLE_LENGTH_FILLER = Array.from(
  { length: 12 },
  () => "A saved page needs enough words to be read as an article, and this sentence adds some.",
).join(" ");

const READY_POLLS_MS = [10, 20, 40, 80, 160, 320];

export async function savedItem(
  request: APIRequestContext,
  input: Readonly<SaveItemInput>,
): Promise<number> {
  const saved = await request.post("/api/items", { data: input });

  expect(saved.status(), `the Paste of ${input.url}`).toBe(201);

  return SavedItemResponseSchema.parse(await saved.json()).item.id;
}

async function readItem<Read>(
  request: APIRequestContext,
  path: string,
  schema: ZodType<{ item: Read }>,
): Promise<Read> {
  const read = await request.get(path);

  expect(read.status(), path).toBe(200);

  return schema.parse(await read.json()).item;
}

export function itemDetail(request: APIRequestContext, id: number) {
  return readItem(request, `/api/v1/items/${String(id)}`, ItemDetailResponseSchema);
}

export function itemStatus(request: APIRequestContext, id: number) {
  return readItem(request, `/api/items/${String(id)}/status`, ItemResponseSchema);
}

export async function readyItem(
  request: APIRequestContext,
  input: Readonly<SaveItemInput>,
): Promise<number> {
  const id = await savedItem(request, input);

  await expect
    .poll(async () => (await itemStatus(request, id)).status, {
      message: `${input.url} leaves processing`,
      intervals: READY_POLLS_MS,
    })
    .toBe("ready");

  return id;
}

export async function removedItem(page: Page, id: number): Promise<number> {
  const removed = await page.request.delete(`/api/v1/items/${String(id)}`, {
    headers: {
      origin: new URL(page.url()).origin,
      ...(await libraryHeader(page.request)),
    },
  });

  return removed.status();
}
