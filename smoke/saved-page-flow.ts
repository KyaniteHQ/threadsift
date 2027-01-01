import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { NOTE_TITLE } from "../src/core/contract/reader-text.ts";
import { SETTINGS } from "../web/src/base/access-text.ts";
import { PAGE } from "../web/src/base/pages.ts";
import {
  ADD_LABEL,
  CARD_TITLES,
  EMPTY_LIST,
  PASTE_LABEL,
  SEARCH_LABEL,
} from "../web/src/base/text.ts";
import {
  HIGHLIGHT_LABEL,
  HIGHLIGHT_NOTE,
  NOTE_SAVE,
  READER_FAILED,
} from "../web/src/reader/reader-text.ts";
import { VIEW_NAMES } from "../web/src/store/view-text.ts";
import { ARTICLE_LENGTH_FILLER, itemStatus, readyItem } from "./saved-item.ts";

const ADD_BUTTON = new RegExp(`^(${ADD_LABEL}|${EMPTY_LIST.add})$`, "u");

const X_LINK = "https://x.com/jack/status/20";

const X_ROW = "x.com/i/status/20";

export const SAVED_PAGE = {
  url: "https://example.com/guides/backing-up-sqlite",
  title: "Backing up SQLite",
};

const PARAGRAPHS = [
  "Copying the database file while the writer is busy can tear a page.",
  "Take the copy with the online backup command instead.",
  ARTICLE_LENGTH_FILLER,
  "Name the copy &copy; &amp; keep it.",
];

const NOTE_WORD = "quillwort";

const OPENED_PAGE = {
  url: "https://example.com/guides/a-page-to-open",
  page: { title: "A page to open", markdown: ARTICLE_LENGTH_FILLER },
};

const OPENED_ROW = "it-opened";

export interface Kept {
  readonly note: string;
  readonly quote: string;
}

export const rows = (page: Page) => page.locator("article.it");

const rowOf = (page: Page, id: number) => page.locator(`article.it[data-key="${String(id)}"]`);

async function openRow(page: Page, title: string): Promise<void> {
  await rows(page).filter({ hasText: title }).getByRole("link").first().click();
}

export async function closeReader(page: Page): Promise<void> {
  await page.locator(".rd-back:visible").click();
  await expect(page.locator(".reader-slot")).toHaveCount(0);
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

const cardTitle = (page: Page, title: string) =>
  page.locator(".ps-title").and(page.getByText(title, { exact: true }));

export async function pasteXLink(page: Page): Promise<void> {
  const row = rows(page).filter({ hasText: X_ROW });

  await page.goto("/");
  await pasteLink(page, X_LINK);
  await expect(row).toBeVisible();
  await page.reload();
  await expect(row).toBeVisible();
  await pasteLink(page, X_LINK);
  await expect(page.locator(".reader:visible")).toContainText(X_ROW);
  await closeReader(page);
  await expect(
    cardTitle(page, CARD_TITLES.unchanged).or(cardTitle(page, CARD_TITLES.refreshed)),
  ).toBeVisible();
}

export async function saveNote(page: Page, text: string): Promise<number> {
  const answered = page.waitForResponse(
    (answer) =>
      answer.request().method() === "PUT" && new URL(answer.url()).pathname.endsWith("/note"),
  );

  await page.getByRole("textbox", { name: NOTE_TITLE, exact: true }).fill(text);
  await page.getByRole("button", { name: NOTE_SAVE, exact: true }).click();

  return (await answered).status();
}

export async function keepParagraph(page: Page, at: number): Promise<void> {
  await page.locator(".rd-orig .md > p:visible").nth(at).selectText();
  await page.getByRole("button", { name: HIGHLIGHT_LABEL, exact: true }).click();
}

async function keepLastParagraph(page: Page): Promise<void> {
  await page.locator(".rd-orig .md > p:visible").last().click({ clickCount: 3 });
  await page.getByRole("button", { name: HIGHLIGHT_LABEL, exact: true }).click();
}

async function typedNoteStaysOpen(page: Page): Promise<void> {
  const field = page.getByRole("textbox", { name: HIGHLIGHT_NOTE.label, exact: true });

  await page.locator(".rd-orig mark:visible").click();
  await page.getByRole("button", { name: HIGHLIGHT_NOTE.add, exact: true }).click();
  await field.fill(NOTE_WORD);
  await page.locator(".rd-title:visible").click();
  await page.keyboard.press("Escape");
  await expect(field, "a press outside and Escape keep the typed text").toHaveValue(NOTE_WORD);
  await page.getByRole("button", { name: SETTINGS.cancel, exact: true }).click();
  await expect(field).toHaveCount(0);
}

export async function keptNoteAndHighlight(page: Page): Promise<Kept> {
  const firstNote = `Read the ${NOTE_WORD} first.`;
  const note = `Read the ${NOTE_WORD} first, then the rest.`;
  const [removed = ""] = PARAGRAPHS;
  const quote = "Name the copy © & keep it.";
  await readyItem(page.request, {
    url: SAVED_PAGE.url,
    page: { markdown: PARAGRAPHS.join("\n\n"), title: SAVED_PAGE.title, author: "Ada Example" },
  });
  const highlights = page.locator(".reader .hl-entry:visible");
  const field = page.getByRole("textbox", { name: NOTE_TITLE, exact: true });

  await page.goto("/");
  await openRow(page, SAVED_PAGE.title);
  await expect(page.locator(".reader:visible")).toContainText(removed);
  await expect(page.locator(".reader:visible")).toContainText(quote);
  expect(await saveNote(page, firstNote), `the save of the Note "${firstNote}"`).toBe(200);
  expect(await saveNote(page, note), `the save of the Note "${note}"`).toBe(200);
  await keepParagraph(page, 0);
  await expect(highlights).toHaveCount(1);
  await keepLastParagraph(page);
  await expect(highlights).toHaveCount(2);
  await highlights.filter({ hasText: removed }).locator(".hl-remove").click();
  await expect(highlights).toHaveCount(1);
  await page.reload();
  await expect(highlights).toHaveCount(1);
  await expect(highlights).toContainText(quote);
  await expect(field).toHaveValue(note);
  await typedNoteStaysOpen(page);

  return { note, quote };
}

export async function searchFindsNote(page: Page): Promise<void> {
  await page.goto("/highlights");
  await expect(page.getByRole("main")).toContainText(NOTE_WORD);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByLabel(SEARCH_LABEL, { exact: true })).toBeFocused();
  await page.keyboard.type(NOTE_WORD);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText(SAVED_PAGE.title);
  await expect(rows(page).locator("mark")).toHaveText(NOTE_WORD);
}

export async function openedItem(page: Page): Promise<void> {
  const id = await readyItem(page.request, OPENED_PAGE);
  const row = rowOf(page, id);
  const stored = async () => (await itemStatus(page.request, id)).opened;

  await page.goto("/");
  await expect(row).not.toContainClass(OPENED_ROW);
  expect(await stored(), "a saved Item is new").toBe(false);
  await page.route(`**/api/v1/items/${String(id)}`, (route) => route.abort());
  await openRow(page, OPENED_PAGE.page.title);
  await expect(page.locator(".reader:visible")).toContainText(READER_FAILED);
  await page.waitForLoadState("networkidle");
  expect(await stored(), "an Item whose page did not load stays new").toBe(false);
  await page.unroute(`**/api/v1/items/${String(id)}`);
  await closeReader(page);
  await expect(row).not.toContainClass(OPENED_ROW);
  await openRow(page, OPENED_PAGE.page.title);
  await expect(page.locator(".reader:visible")).toContainText(OPENED_PAGE.page.title);
  await expect.poll(stored, { message: "the open Item is opened" }).toBe(true);
  await closeReader(page);
  await expect(row).toContainClass(OPENED_ROW);
  await page.reload();
  await expect(row).toContainClass(OPENED_ROW);
  await page.getByRole("link", { name: VIEW_NAMES["to-read"], exact: true }).click();
  await expect(row).toHaveCount(0);
  await expect(rows(page).first()).toBeVisible();
  await page
    .getByRole("banner")
    .getByRole("link", { name: PAGE.library.title, exact: true })
    .click();
  await expect(row).toBeVisible();
}
