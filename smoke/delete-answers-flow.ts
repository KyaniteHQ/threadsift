import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { DELETE_LABEL } from "../web/src/delete-text.ts";
import { FIRST, rowOf, rows } from "./address-items.ts";
import { DELETED_ALONE } from "./delete-items.ts";
import type { DeletedPages } from "./delete-items.ts";
import {
  UNDO_MS,
  deleteFromTheReader,
  deletedFromItsRow,
  deletedId,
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

export async function settledAfterRefusals(
  page: Page,
  { unauthorized, missing, replaced }: DeletedPages,
): Promise<void> {
  const statuses = new Map([
    [unauthorized.id, 401],
    [missing.id, 404],
    [replaced.id, 412],
  ]);
  const asked = new Map<number, number>();

  await page.route(guardedDelete, async (route) => {
    const id = deletedId(route.request());
    const times = (asked.get(id) ?? 0) + 1;

    if (times === 1) await route.fetch().then(() => route.abort());
    else if (times === 2) await route.fulfill({ status: statuses.get(id) ?? 500, json: {} });
    else await route.continue();

    asked.set(id, times);
  });
  await openThenPause(page, DELETED_ALONE);
  await deletedFromItsRow(page, unauthorized);
  await deletedFromItsRow(page, missing);
  await deletedFromItsRow(page, replaced);
  await answersLost(page, () => Math.min(...[...statuses.keys()].map((id) => asked.get(id) ?? 0)));
  await expect(said(page, "deleted", unauthorized.title)).toBeVisible();
  await expect(said(page, "deleted", missing.title)).toBeVisible();
  await expect(said(page, "deleted", replaced.title)).toBeVisible();
  await expect(rows(page).first()).toBeVisible();
  await expect(rowOf(page, missing.id)).toHaveCount(0);
  await page.unroute(guardedDelete);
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
