import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { NOTE_TITLE } from "../src/core/contract/reader-text.ts";
import { NOTE_SAVE } from "../web/src/reader-text.ts";
import {
  ADD_LABEL,
  CARD_TITLES,
  CLEAR_SEARCH,
  EMPTY_LIST,
  PASTE_LABEL,
  SEARCH_LABEL,
} from "../web/src/text.ts";
import { addressOf, backControl, rowOf, rows } from "./address-items.ts";
import { heldGet, listReads } from "./held-reads.ts";
import { ownUrls, savedItem } from "./saved-item.ts";
import { atPhoneWidth } from "./screen-checks.ts";

const ADD_BUTTON = new RegExp(`^(${ADD_LABEL}|${EMPTY_LIST.add})$`, "u");

const NO_MATCH = "no item holds this text";

const NOTE_WORD = "quillwort";

const noteWrites = (url: URL) => url.pathname.endsWith("/note");

const noteSaved = (page: Page) =>
  page.waitForResponse(
    (answer) => answer.request().method() === "PUT" && noteWrites(new URL(answer.url())),
  );

async function saveNote(page: Page, text: string): Promise<void> {
  await page.getByRole("textbox", { name: NOTE_TITLE, exact: true }).fill(text);
  await page.getByRole("button", { name: NOTE_SAVE, exact: true }).click();
}

const search = (page: Page) => page.getByLabel(SEARCH_LABEL, { exact: true });

const clearControl = (page: Page) =>
  page.getByRole("search").getByRole("button", { name: CLEAR_SEARCH, exact: true });

const clearSearch = (page: Page) => clearControl(page).click();

async function closedReader(page: Page): Promise<void> {
  await backControl(page).click();
  await expect(page.locator(".reader-slot")).toHaveCount(0);
}

async function noteLeavesSearch(page: Page): Promise<void> {
  const answered = noteSaved(page);

  await saveNote(page, `Read the ${NOTE_WORD} first.`);
  expect((await answered).status()).toBe(200);
  await closedReader(page);
  await search(page).fill(NOTE_WORD);
  await expect(rows(page)).toHaveCount(1);
  await rows(page).getByRole("link").first().click();

  const held = Promise.withResolvers<void>();
  const changed = noteSaved(page);

  await page.route(noteWrites, async (route) => {
    await held.promise;
    await route.fallback();
  });
  try {
    await saveNote(page, "Read the page first.");
    await closedReader(page);
    await expect(rows(page), "the results while the save is on its way").toHaveCount(1);
    held.resolve();
    expect((await changed).status()).toBe(200);
    await expect(rows(page), "the results once the Note is saved").toHaveCount(0);
  } finally {
    held.resolve();
    await page.unroute(noteWrites);
  }
  await clearSearch(page);
}

export interface SavedPage {
  readonly link: string;
  readonly title: string;
  readonly text: string;
  readonly sentence: string;
}

export async function readSavedPage(page: Page, saved: Readonly<SavedPage>): Promise<void> {
  await savedItem(page.request, {
    url: saved.link,
    page: { markdown: saved.text, title: saved.title, author: "Ada Example" },
  });
  await page.goto("/?view=all");
  await page
    .locator("article.it")
    .filter({ hasText: saved.title })
    .getByRole("link")
    .first()
    .click();
  await expect(page.locator(".reader")).toContainText(saved.sentence);
}

export async function pasteOutsideTheSearch(page: Page, open: Readonly<SavedPage>): Promise<void> {
  const title = page.locator(".reader").getByRole("heading", { name: open.title, exact: true });
  const id = Number(new URL(page.url()).pathname.split("/").at(-1));

  await expect(title).toBeVisible();
  await closedReader(page);
  await expect(rowOf(page, id).getByRole("link").first()).toBeFocused();
  await search(page).fill(NO_MATCH);
  await expect(page.locator(".noresults")).toBeVisible();

  await pasteLink(page, open.link);
  await expect(title).toBeVisible();
  await expect(page).toHaveURL(addressOf(id));
  await closedReader(page);
  await expect(search(page)).toHaveValue(NO_MATCH);
  await expect(page.locator(".lib-main")).toBeFocused();
  await clearSearch(page);
  await rowOf(page, id).getByRole("link").first().click();
  await noteLeavesSearch(page);

  await atPhoneWidth(page, async () => {
    const pending = heldGet();
    await page.route(listReads, pending.hold);
    try {
      await page.goto("/?view=all");
      await pending.reached;
      await pasteLink(page, open.link);
      await expect(page).toHaveURL(addressOf(id));
      await expect(title).toBeVisible();
    } finally {
      pending.release();
      await page.unroute(listReads, pending.hold);
    }
  });
}

export async function pasteLink(page: Page, link: string): Promise<void> {
  await page
    .getByRole("textbox", { name: PASTE_LABEL, exact: true })
    .and(page.locator("input:not([inert] *)"))
    .fill(link);
  await page
    .getByRole("banner")
    .or(page.locator(".zero"))
    .getByRole("button", { name: ADD_BUTTON })
    .click();
}

const X_LINK = "https://x.com/someone/status/1234567890";

const X_ROW = "x.com/i/status/1234567890";

export function cardTitle(page: Page, title: string): Locator {
  return page.locator(".ps-title").and(page.getByText(title, { exact: true }));
}

export async function pasteXLink(page: Page): Promise<void> {
  const row = rows(page).filter({ hasText: X_ROW });

  ownUrls(page.request, [X_LINK]);
  await page.goto("/?view=all");
  await pasteLink(page, X_LINK);
  await expect(row).toBeVisible();
  await page.reload();
  await expect(row).toBeVisible();
  await pasteLink(page, X_LINK);
  await closedReader(page);
  await expect(
    cardTitle(page, CARD_TITLES.unchanged).or(cardTitle(page, CARD_TITLES.refreshed)),
  ).toBeVisible();
}
