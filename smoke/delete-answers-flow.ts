import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { DELETE_LABEL } from "../web/src/delete-text.ts";
import { FIRST } from "./address-items.ts";
import {
  UNDO_MS,
  deleteFromTheReader,
  guardedDelete,
  openThenPause,
  openWhilePaused,
  said,
  undo,
} from "./delete-presses.ts";
import { DRAFTS, onlyHere, refusableDrafts, refuse } from "./note-drafts-flow.ts";
import { noteField } from "./reader-side-items.ts";
import { markedElsewhere } from "./saved-item.ts";
import { messages } from "./screen-checks.ts";

const ASKS_AGAIN_MS = 10_000;

const SECOND_MS = 1000;

const DRAFT = "A draft that outlives a delete.";

async function answersLost(page: Page, times: () => number): Promise<void> {
  await page.clock.runFor(UNDO_MS);
  await expect.poll(times).toBe(1);
  await page.clock.runFor(ASKS_AGAIN_MS);
  await expect.poll(times).toBe(2);
  await expect(messages(page).getByRole("button", { name: DELETE_LABEL, exact: true })).toHaveCount(
    0,
  );
  await expect
    .poll(
      async () => {
        await page.clock.runFor(SECOND_MS);

        return times();
      },
      { message: "the last request", intervals: [50] },
    )
    .toBe(3);
}

async function draftIsThere(page: Page, id: number): Promise<void> {
  await openWhilePaused(page, id);
  await expect(noteField(page)).toHaveValue(DRAFT);
  await expect(onlyHere(page)).toBeVisible();
}

export async function draftSurvives(page: Page, first: number): Promise<void> {
  let asked = 0;

  await openThenPause(page, "/?view=all");
  await page.evaluate(refusableDrafts, DRAFTS);
  await openWhilePaused(page, first);
  await refuse(page, true);
  await noteField(page).fill(DRAFT);
  await deleteFromTheReader(page, FIRST.itemTitle);
  await undo(page).click();
  await draftIsThere(page, first);
  await deleteFromTheReader(page, FIRST.itemTitle);
  await markedElsewhere(page.request, first, true);
  await page.clock.runFor(UNDO_MS);
  await expect(said(page, "changed", FIRST.itemTitle)).toBeVisible();
  await draftIsThere(page, first);
  await page.route(guardedDelete, async (route) => {
    await route.abort();
    asked += 1;
  });
  await deleteFromTheReader(page, FIRST.itemTitle);
  await answersLost(page, () => asked);
  await expect(said(page, "unknown", FIRST.itemTitle)).toBeVisible();
  await draftIsThere(page, first);
  await page.unroute(guardedDelete);
  await refuse(page, false);
}
