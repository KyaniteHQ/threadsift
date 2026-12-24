import { expect, test } from "@playwright/test";
import type { APIRequestContext } from "@playwright/test";

import { catalogKey } from "../src/core/contract/catalog-key.ts";
import type { Item } from "../src/core/contract/item-wire.ts";
import type { SaveItemInput } from "../src/core/contract/save-wire.ts";
import { TopicPageSchema } from "../src/core/contract/topic-overview-contract.ts";
import { topicApiPath } from "../src/core/contract/topic-path.ts";
import { itemDetail, itemStatus, savedItem } from "./saved-item.ts";

export function digestStates(request: APIRequestContext, ids: ReadonlyArray<number>) {
  return Promise.all(
    ids.map(async (id) => {
      const item = await itemDetail(request, id);

      return item.digest === null ? item.digestOutcome : "digest";
    }),
  );
}

export async function readTopicPage(request: APIRequestContext, topic: string) {
  const answer = await request.get(topicApiPath(catalogKey(topic)));

  expect(answer.status(), `the Topic page of ${topic}`).toBe(200);

  return TopicPageSchema.parse(await answer.json());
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
