import { expect } from "@playwright/test";
import type { APIRequestContext } from "@playwright/test";

import {
  OlderChangedSchema,
  OlderSwapResponseSchema,
  ShelfResponseSchema,
} from "../src/core/contract/shelf-contract.ts";
import { DAY_MS } from "../src/core/contract/time-units.ts";
import { libraryHeader } from "./library-header.ts";
import { itemDetail, runOnDatabase, savedItem, writeHeaders } from "./saved-item.ts";

const TEXT = Array.from({ length: 24 }, () => "An older page has enough text to read again.").join(
  " ",
);

const oldPage = (name: string) => ({
  url: `https://older-item.invalid/${name}`,
  page: { markdown: TEXT, title: `An older Item, ${name}` },
});

export async function checkOlderItem(request: APIRequestContext): Promise<void> {
  const ids = [
    await savedItem(request, oldPage("first")),
    await savedItem(request, oldPage("second")),
  ];

  await expect
    .poll(
      async () => {
        const saved = await Promise.all(ids.map((id) => itemDetail(request, id)));

        return saved.every(({ postText }) => postText !== null);
      },
      { message: "the texts of the older Items" },
    )
    .toBe(true);
  await runOnDatabase(
    `update items set saved_at = saved_at - ${String(2 * DAY_MS)} where id in (${ids.join(", ")})`,
  );
  await runOnDatabase("update database_identity set no_older_on = null");

  const shelf = async () => {
    const read = await request.get("/api/shelf", { headers: await libraryHeader(request) });

    expect(read.status(), "the shelf").toBe(200);

    const { day, older } = ShelfResponseSchema.parse(await read.json());

    if (older === null) throw new Error("The shelf holds no older Item");

    return { day, older: older.id };
  };
  const { day, older } = await shelf();
  const press = async () =>
    request.post("/api/shelf/older", {
      data: { replaces: older, day },
      headers: await writeHeaders(request),
    });
  const swapped = await press();

  expect(swapped.status(), "a press on Another").toBe(200);

  const { older: next } = OlderSwapResponseSchema.parse(await swapped.json());

  expect(next.id, "the Item after the swap").not.toBe(older);
  expect((await shelf()).older, "the shelf after the swap").toBe(next.id);

  const repeated = await press();

  expect(repeated.status(), "a second press on the first Item").toBe(409);
  OlderChangedSchema.parse(await repeated.json());
  expect((await shelf()).older, "the shelf after the refused press").toBe(next.id);
}
