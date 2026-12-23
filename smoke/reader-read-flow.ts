import { expect, test } from "@playwright/test";
import type { Page, Route } from "@playwright/test";

import { READER_FAILED } from "../web/src/reader-text.ts";
import { RETRY_LABEL } from "../web/src/text.ts";
import {
  FIRST,
  LAST_TITLE,
  LIBRARY,
  addressOf,
  backControl,
  rowOf,
  savedLast,
} from "./address-items.ts";
import { heldGet, listReads } from "./held-reads.ts";
import { secondDraftWins } from "./note-drafts-flow.ts";
import { noteSaves } from "./note-saves-flow.ts";
import { readerArrivals } from "./reader-arrival-flow.ts";
import { readerOverTheLibrary, readerTitle } from "./reader-page-flow.ts";
import { afterTwoFrames, reader } from "./reader-side-items.ts";

type Opened = Readonly<{ first: number; last: number }>;

const LEFT_BEHIND = "An answer the page had left behind.";

const readsOf = (id: number) => (url: URL) =>
  url.pathname === `/api/items/${String(id)}` || url.pathname === `/api/items/${String(id)}/status`;

const detailOf = (id: number) => (url: URL) => url.pathname === `/api/items/${String(id)}`;

async function itemFails(page: Page, last: number): Promise<void> {
  const reads = readsOf(last);
  const failed = reader(page).getByRole("alert").filter({ hasText: READER_FAILED });

  await page.route(reads, (route) => route.abort());
  await page.goto(`/items/${String(last)}`);
  await expect(failed).toBeVisible();
  await expect(backControl(page)).toBeVisible();
  await page.unroute(reads);
  await reader(page).getByRole("button", { name: RETRY_LABEL, exact: true }).click();
  await expect(readerTitle(page)).toHaveText(LAST_TITLE);
}

async function lateAnswer(page: Page, { first, last }: Opened): Promise<void> {
  const held = heldGet();
  const reads = readsOf(last);

  await page.route(reads, held.hold);
  await page.goto(`/items/${String(last)}`);
  await held.reached;
  await backControl(page).click();
  await rowOf(page, first).getByRole("link").first().click();
  await expect(readerTitle(page)).toHaveText(FIRST.itemTitle);
  held.release();
  await afterTwoFrames(page);
  await expect(page).toHaveURL(addressOf(first));
  await expect(readerTitle(page)).toHaveText(FIRST.itemTitle);
  await page.unroute(reads);
}

function heldFirstAnswer() {
  const reached = Promise.withResolvers<void>();
  const { promise, resolve } = Promise.withResolvers<void>();
  const asked = { count: 0 };

  return {
    reached: reached.promise,
    release: resolve,
    asked,
    hold: async (route: Route): Promise<void> => {
      asked.count += 1;

      if (asked.count > 1) {
        await route.fallback();

        return;
      }

      const response = await route.fetch();
      const body = (await response.text()).replaceAll("An address names a page", LEFT_BEHIND);

      reached.resolve();
      await promise;
      await route.fulfill({ response, body });
    },
  };
}

async function showsTheSecondAnswer(
  page: Page,
  held: ReturnType<typeof heldFirstAnswer>,
): Promise<void> {
  await expect(reader(page)).toContainText("An address names a page");
  held.release();
  await afterTwoFrames(page);
  await expect(reader(page)).not.toContainText(LEFT_BEHIND);
  expect(held.asked.count, "reads of the Item").toBe(2);
}

async function leftBeforeItsEarlyAnswer(page: Page, { first }: Opened): Promise<void> {
  const held = heldFirstAnswer();
  const detail = detailOf(first);

  await page.route(detail, held.hold);
  await page.goto(`/items/${String(first)}`);
  await held.reached;
  await backControl(page).click();
  await expect(page).toHaveURL(LIBRARY);
  await rowOf(page, first).getByRole("link").first().click();
  await showsTheSecondAnswer(page, held);
  await page.unroute(detail);
}

async function anotherLibraryBeforeTheEarlyAnswer(page: Page, { first }: Opened): Promise<void> {
  const held = heldFirstAnswer();
  const lists = { count: 0 };

  await page.route(detailOf(first), held.hold);
  await page.route(listReads, async (route) => {
    lists.count += 1;

    if (lists.count > 1) {
      await route.fallback();

      return;
    }

    await held.reached;
    await page.route("**/api/session", async (session) => {
      const response = await session.fetch();
      const json: unknown = await response.json();

      await session.fulfill({
        response,
        json: Object.assign({}, json, { database: "a-library-restored-here" }),
      });
    });
    await route.fulfill({ status: 401, json: { error: "signed out" } });
  });
  await page.goto(`/items/${String(first)}`);
  await showsTheSecondAnswer(page, held);
  await page.unrouteAll();
  await page.goto("/?view=all");
}

async function readsOfTheReader(page: Page, items: Opened): Promise<void> {
  await test.step("an Item that cannot be read says so with a way back, and Try again opens it", () =>
    itemFails(page, items.last));
  await test.step("the answer for an Item the owner left changes neither the address nor the open Item", () =>
    lateAnswer(page, items));
  await test.step("an Item left before its first answer and opened again is read again", () =>
    leftBeforeItsEarlyAnswer(page, items));
  await test.step("an Item of another library at the same address is read again", () =>
    anotherLibraryBeforeTheEarlyAnswer(page, items));
}

export async function readerFlow(
  page: Page,
  { first, second }: Readonly<{ first: number; second: number }>,
): Promise<void> {
  const items = { first, last: await savedLast(page) };

  await readerOverTheLibrary(page, items);
  await readsOfTheReader(page, items);
  await readerArrivals(page, second);
  await noteSaves(page, first);
  await test.step("a Note draft the browser refuses to store says so, comes back when the Reader opens again, and is gone with the stored one once it is saved", () =>
    secondDraftWins(page, first));
}
