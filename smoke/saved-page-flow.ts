import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { NOTE_TITLE } from "../src/core/contract/reader-text.ts";
import { NOTE_SAVE } from "../web/src/reader-text.ts";
import {
  ADD_LABEL,
  CARD_TITLES,
  CLEAR_SEARCH,
  PASTE_LABEL,
  SEARCH_LABEL,
} from "../web/src/text.ts";
import { heldGet, listReads } from "./held-reads.ts";
import { ownUrls, savedItem } from "./saved-item.ts";
import { atPhoneWidth } from "./screen-checks.ts";

const NO_MATCH = "no item holds this text";

const NOTE_WORD = "quillwort";

async function noteLeavesSearch(page: Page, title: Locator): Promise<void> {
  const note = page.getByRole("textbox", { name: NOTE_TITLE, exact: true });
  const rows = page.locator("article.it");
  const saved = async (text: string): Promise<void> => {
    const answered = page.waitForResponse(
      (answer) => answer.request().method() === "PUT" && answer.url().endsWith("/note"),
    );

    await note.fill(text);
    await page.getByRole("button", { name: NOTE_SAVE, exact: true }).click();
    expect((await answered).status()).toBe(200);
  };
  const searched = page.waitForResponse(
    (answer) => new URL(answer.url()).searchParams.get("q") === NOTE_WORD,
  );

  await saved(`Read the ${NOTE_WORD} first.`);
  await page.getByLabel(SEARCH_LABEL, { exact: true }).fill(NOTE_WORD);
  await searched;
  await expect(rows).toHaveCount(1);
  await expect(title).toBeVisible();
  await saved("Read the page first.");
  await expect(rows).toHaveCount(0);
  await page.getByRole("button", { name: CLEAR_SEARCH, exact: true }).click();
  await expect(title).toBeVisible();
  await saved(`Read the ${NOTE_WORD} first.`);
  await searchedWhileSaving(page, note, rows);
  await page.getByRole("button", { name: CLEAR_SEARCH, exact: true }).click();
  await expect(title).toBeVisible();
}

const noteWrites = (url: URL) => url.pathname.endsWith("/note");

async function searchedWhileSaving(page: Page, note: Locator, rows: Locator): Promise<void> {
  const held = Promise.withResolvers<void>();
  const searchedAgain = page.waitForResponse(
    (answer) => new URL(answer.url()).searchParams.get("q") === NOTE_WORD,
  );

  await page.route(noteWrites, async (route) => {
    await held.promise;
    await route.fallback();
  });
  try {
    const answered = page.waitForResponse(
      (answer) => answer.request().method() === "PUT" && answer.url().endsWith("/note"),
    );

    await note.fill("Read the page first.");
    await page.getByRole("button", { name: NOTE_SAVE, exact: true }).click();
    await page.getByLabel(SEARCH_LABEL, { exact: true }).fill(NOTE_WORD);
    await searchedAgain;
    await expect(rows, "a search that answered before the Note save").toHaveCount(1);
    held.resolve();
    expect((await answered).status()).toBe(200);
    await expect(rows, "the save that answered after the search").toHaveCount(0);
  } finally {
    held.resolve();
    await page.unroute(noteWrites);
  }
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
  await page.reload();
  await page
    .locator("article.it")
    .filter({ hasText: saved.title })
    .getByRole("link")
    .first()
    .click();
  await expect(page.locator(".reader")).toContainText(saved.sentence);
}

export async function noReaderWithoutMatches(page: Page, open: Readonly<SavedPage>): Promise<void> {
  const reader = page.locator(".reader");
  const title = reader.getByRole("heading", { name: open.title, exact: true });
  const clear = page.getByRole("button", { name: CLEAR_SEARCH, exact: true });
  const id = Number(new URL(page.url()).pathname.split("/").at(-1));
  const address = new RegExp(`/items/${String(id)}$`, "u");

  await expect(title).toBeVisible();
  await page.getByLabel(SEARCH_LABEL, { exact: true }).fill(NO_MATCH);
  await expect(clear).toBeVisible();
  await expect(reader).toHaveCount(0);
  await expect(page.locator(".reader-ph")).toBeVisible();
  await expect(page).toHaveURL(address);

  await clear.focus();
  await page.keyboard.press("Escape");
  await expect(page.locator(".reader-ph")).toBeVisible();
  await expect(page).toHaveURL(address);

  await pasteLink(page, open.link);
  await expect(title).toBeVisible();
  await expect(clear).toBeVisible();

  await clear.click();
  await expect(title).toBeVisible();
  await expect(page).toHaveURL(address);
  await noteLeavesSearch(page, title);

  await atPhoneWidth(page, async () => {
    const pending = heldGet();
    await page.route(listReads, pending.hold);
    try {
      await page.goto("/");
      await pending.reached;
      await pasteLink(page, open.link);
      await expect(page).toHaveURL(address);
      await expect(title).toBeVisible();
    } finally {
      pending.release();
      await page.unroute(listReads, pending.hold);
    }
  });
}

export async function pasteLink(page: Page, link: string): Promise<void> {
  await page.getByRole("textbox", { name: PASTE_LABEL, exact: true }).fill(link);
  await page.getByRole("button", { name: ADD_LABEL, exact: true }).click();
}

const X_LINK = "https://x.com/someone/status/1234567890";

const X_ROW = "x.com/i/status/1234567890";

function cardTitle(page: Page, title: string): Locator {
  return page.locator(".ps-title").and(page.getByText(title, { exact: true }));
}

export async function pasteXLink(page: Page): Promise<void> {
  const row = page.locator("article.it.it-link-only");

  ownUrls(page.request, [X_LINK]);
  await pasteLink(page, X_LINK);
  await expect(row).toContainText(X_ROW);
  await page.reload();
  await expect(row).toContainText(X_ROW);
  await pasteLink(page, X_LINK);
  await expect(
    cardTitle(page, CARD_TITLES.unchanged).or(cardTitle(page, CARD_TITLES.refreshed)),
  ).toBeVisible();
}
