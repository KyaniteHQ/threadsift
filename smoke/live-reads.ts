import { expect, test } from "@playwright/test";
import type { APIRequestContext } from "@playwright/test";

import { ItemPageResponseSchema } from "../src/core/contract/item-route-wire.ts";
import type { Item } from "../src/core/contract/item-wire.ts";
import type { SaveItemInput } from "../src/core/contract/save-wire.ts";
import { itemDetail, itemStatus, savedItem } from "./saved-item.ts";

export function digestStates(request: APIRequestContext, ids: ReadonlyArray<number>) {
  return Promise.all(
    ids.map(async (id) => {
      const item = await itemDetail(request, id);

      return item.digest === null ? item.digestOutcome : "digest";
    }),
  );
}

export async function readTopicItems(request: APIRequestContext, topic: string) {
  const query = new URLSearchParams({ view: "all", topic });
  const answer = await request.get(`/api/v1/items?${query.toString()}`);

  expect(answer.status(), `the Items of the Topic ${topic}`).toBe(200);

  return ItemPageResponseSchema.parse(await answer.json()).items;
}

async function pasteAndSettle(
  request: APIRequestContext,
  input: Readonly<SaveItemInput>,
): Promise<number> {
  const id = await savedItem(request, input);
  let settled: Item | undefined;

  await expect
    .poll(
      async () => {
        settled = await itemStatus(request, id);

        return settled.status;
      },
      { message: `${input.url} leaves processing`, timeout: 60_000 },
    )
    .not.toBe("processing");

  expect({ status: settled?.status, fetch: settled?.fetch }, `${input.url} is read`).toEqual({
    status: "ready",
    fetch: "ok",
  });

  return id;
}

export function pasteStep(
  request: APIRequestContext,
  label: string,
  input: Readonly<SaveItemInput>,
): Promise<number> {
  return test.step(`Paste ${label} and read it`, () => pasteAndSettle(request, input));
}
