import { expect } from "@playwright/test";
import type { APIRequestContext } from "@playwright/test";

import { NOW_HEADER } from "../src/core/contract/access-contract.ts";
import { SessionStateSchema } from "../src/core/contract/access-wire.ts";
import {
  DeleteRefusedSchema,
  GuardedDeleteResponseSchema,
} from "../src/core/contract/guarded-delete-contract.ts";
import { itemDetail, markedItem, savedItem, writeHeaders } from "./saved-item.ts";

const TEXT = Array.from({ length: 24 }, () => "A page that its owner is about to delete.").join(
  " ",
);

const SOON_MS = 30_000;

export async function checkGuardedDelete(request: APIRequestContext): Promise<void> {
  const id = await savedItem(request, {
    url: "https://guarded-delete.invalid/page",
    page: { markdown: TEXT, title: "An Item to delete" },
  });
  const path = `/api/items/${String(id)}`;

  await expect
    .poll(async () => (await itemDetail(request, id)).postText, { message: "the text of the Item" })
    .not.toBeNull();

  const answered = await request.get("/api/session");
  const session = SessionStateSchema.parse(await answered.json());
  const now = Number(answered.headers()[NOW_HEADER]);

  if (session.state !== "signed-in") throw new Error("The delete needs a signed-in owner");

  const { revision: seen } = await itemDetail(request, id);
  const headers = await writeHeaders(request);
  const press = (itemRevision: number, notAfter: number) =>
    request.post(`${path}/delete`, {
      data: { itemRevision, signIn: session.signIn ?? "", notAfter },
      headers,
    });
  const refusal = async (itemRevision: number, notAfter: number) => {
    const refused = await press(itemRevision, notAfter);

    expect(refused.status(), "a refused delete").toBe(409);

    return DeleteRefusedSchema.parse(await refused.json()).code;
  };
  const outcome = async (itemRevision: number) =>
    GuardedDeleteResponseSchema.parse(await (await press(itemRevision, now + SOON_MS)).json())
      .outcome;

  expect((await markedItem(request, id, { read: true, itemRevision: seen })).status()).toBe(200);
  expect(await refusal(seen, now + SOON_MS), "a delete pressed before the mark").toBe(
    "item-changed",
  );
  expect(await refusal(seen + 1, now - SOON_MS), "a delete after its deadline").toBe("too-late");
  expect(await refusal(seen + 1, now + 10 * SOON_MS), "a deadline too far ahead").toBe("too-early");
  expect((await request.get(path)).status(), "the Item after the refusals").toBe(200);
  expect(await outcome(seen + 1), "the delete").toBe("deleted");
  expect(await outcome(seen + 1), "the delete sent again").toBe("gone");
  expect((await request.get(path)).status(), "the Item after the delete").toBe(404);
}
