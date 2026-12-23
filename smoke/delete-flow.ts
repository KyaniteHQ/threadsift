import { test } from "@playwright/test";
import type { Page } from "@playwright/test";

import type { AddressItems } from "./address-items.ts";
import { draftSurvives, settledAfterRefusals } from "./delete-answers-flow.ts";
import { deletedPages, disagreeing } from "./delete-items.ts";
import {
  escapeIsUndo,
  leavingKeeps,
  pasteKeeps,
  signOutKeeps,
  undoOfAnItemGone,
} from "./delete-keeps-flow.ts";
import { onlyItemWaits } from "./delete-only-item-flow.ts";
import { hiddenEverywhereUntilUndo } from "./delete-places-flow.ts";
import { sentDeletes } from "./delete-presses.ts";

export async function deleteFlow(
  page: Page,
  { items, key }: Readonly<{ items: AddressItems; key: string }>,
): Promise<void> {
  const pages = await deletedPages(page);
  const { pasted, twice } = pages;
  const sent = sentDeletes(page);

  await disagreeing(page, items, twice.id);
  await test.step("a deleted Item leaves the shelf, the Library, its Topic page, the Related Items, Highlights, the Log and Proposals at once, and Undo brings it back to all of them with the focus on its link", () =>
    hiddenEverywhereUntilUndo(page, items, sent));
  await test.step("Escape in the message is Undo", () => escapeIsUndo(page, pasted, sent));
  await test.step("a Paste of the deleted link keeps the Item and opens it", () =>
    pasteKeeps(page, pasted, sent));
  await test.step("a page that is left or reloaded before the end keeps the Item", () =>
    leavingKeeps(page, pasted, sent));
  await test.step("a sign-out before the end keeps the Item", () =>
    signOutKeeps(page, { item: pasted, key }, sent));
  await test.step("an Undo after another browser deleted the Item shows the list without it", () =>
    undoOfAnItemGone(page, twice));
  await test.step("a delete whose first answer was lost is settled by its last request, whatever refusal came between", () =>
    settledAfterRefusals(page, pages));
  await test.step("a Note draft that the browser refuses to store outlives an Undo, a refused delete and three lost answers", () =>
    draftSurvives(page, items.first));
  await test.step("while the only Item waits for its delete the Library shows no list and no empty state", () =>
    onlyItemWaits(page, items.second));
}
