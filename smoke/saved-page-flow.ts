import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { NOTE_TITLE } from "../src/core/contract/reader-text.ts";
import { SETTINGS } from "../web/src/base/access-text.ts";
import { BOX, LIST } from "../web/src/base/text.ts";
import { HIGHLIGHT_BOX, NOTE_SAVE, READER_FAILED } from "../web/src/reader/reader-text.ts";
import { ARTICLE_LENGTH_FILLER, itemStatus, readyItem } from "./saved-item.ts";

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
];

const NOTE_WORD = "quillwort";

const ON_HIGHLIGHT = "Try this on the old laptop.";

const OPENED_PAGE = {
  url: "https://example.com/guides/a-page-to-open",
  page: { title: "A page to open", markdown: ARTICLE_LENGTH_FILLER },
};

export interface Kept {
  readonly note: string;
  readonly quote: string;
}

export const rows = (page: Page) => page.locator("[data-key]");

const rowIn = (page: Page, group: string, id: number) =>
  page.getByRole("region", { name: group, exact: true }).locator(`[data-key="${String(id)}"]`);

const boxOf = (page: Page) => page.getByRole("textbox", { name: BOX.label, exact: true });

async function openRow(page: Page, title: string): Promise<void> {
  await rows(page).filter({ hasText: title }).getByRole("link").first().click();
}

export async function closeReader(page: Page): Promise<void> {
  await page.locator("[data-reader-back]").click();
  await expect(page.locator("[data-reader]")).toHaveCount(0);
}

export async function pasteLink(page: Page, link: string): Promise<void> {
  await boxOf(page).fill(link);
  await boxOf(page).press("Enter");
}

export async function pasteXLink(page: Page): Promise<void> {
  const row = rows(page).filter({ hasText: X_ROW });

  await page.goto("/");
  await pasteLink(page, X_LINK);
  await expect(row).toBeVisible();
  await page.reload();
  await expect(row).toBeVisible();
  await pasteLink(page, X_LINK);
  await expect(page.locator("[data-reader]")).toContainText(X_ROW);
  await closeReader(page);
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
  await page.locator('[data-target="#post"] > p').nth(at).selectText();
  await page.getByRole("button", { name: HIGHLIGHT_BOX.keep, exact: true }).click();
}

async function inHighlightBox(page: Page, words: string, button: string): Promise<void> {
  await page.locator("mark", { hasText: words }).click();
  await page.getByRole("button", { name: button, exact: true }).click();
}

async function typedNoteStaysOpen(page: Page, quote: string): Promise<void> {
  const field = page.getByRole("textbox", { name: HIGHLIGHT_BOX.noteLabel, exact: true });

  await inHighlightBox(page, quote, HIGHLIGHT_BOX.changeNote);
  await field.fill(NOTE_WORD);
  await page.locator("[data-reader-title]").click();
  await page.keyboard.press("Escape");
  await expect(field, "a press outside and Escape keep the typed text").toHaveValue(NOTE_WORD);
  await page.getByRole("button", { name: SETTINGS.cancel, exact: true }).click();
  await expect(field).toHaveCount(0);
}

export async function keptNoteAndHighlight(page: Page): Promise<Kept> {
  const firstNote = `Read the ${NOTE_WORD} first.`;
  const note = `Read the ${NOTE_WORD} first, then the rest.`;
  const [removed = "", quote = ""] = PARAGRAPHS;
  await readyItem(page.request, {
    url: SAVED_PAGE.url,
    page: { markdown: PARAGRAPHS.join("\n\n"), title: SAVED_PAGE.title, author: "Ada Example" },
  });
  const highlights = page.locator("[data-entry]");
  const field = page.getByRole("textbox", { name: NOTE_TITLE, exact: true });

  await page.goto("/");
  await openRow(page, SAVED_PAGE.title);
  await expect(page.locator("[data-reader]")).toContainText(removed);
  expect(await saveNote(page, firstNote), `the save of the Note "${firstNote}"`).toBe(200);
  expect(await saveNote(page, note), `the save of the Note "${note}"`).toBe(200);
  await keepParagraph(page, 0);
  await expect(highlights).toHaveCount(1);
  await keepParagraph(page, 1);
  await expect(highlights).toHaveCount(2);
  await inHighlightBox(page, removed, HIGHLIGHT_BOX.remove);
  await expect(highlights).toHaveCount(1);
  await inHighlightBox(page, quote, HIGHLIGHT_BOX.addNote);
  await page.getByRole("textbox", { name: HIGHLIGHT_BOX.noteLabel }).fill(ON_HIGHLIGHT);
  await page.getByRole("button", { name: HIGHLIGHT_BOX.saveNote, exact: true }).click();
  await expect(highlights).toContainText(ON_HIGHLIGHT);
  await page.reload();
  await expect(highlights).toHaveCount(1);
  await expect(highlights).toContainText(quote);
  await expect(highlights).toContainText(ON_HIGHLIGHT);
  await expect(field).toHaveValue(note);
  await typedNoteStaysOpen(page, quote);

  return { note, quote };
}

export async function searchFindsNote(page: Page): Promise<void> {
  await page.goto("/highlights");
  await expect(page.getByRole("main")).toContainText(NOTE_WORD);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(boxOf(page)).toBeFocused();
  await page.keyboard.type(NOTE_WORD);
  await page.keyboard.press("Enter");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText(SAVED_PAGE.title);
  await expect(rows(page).locator("mark")).toHaveText(NOTE_WORD);
}

export async function openedItem(page: Page): Promise<void> {
  const id = await readyItem(page.request, OPENED_PAGE);
  const waiting = rowIn(page, LIST.toRead, id);
  const stored = async () => (await itemStatus(page.request, id)).opened;

  await page.goto("/");
  await expect(waiting).toBeVisible();
  expect(await stored(), "a saved Item is new").toBe(false);
  await page.route(`**/api/v1/items/${String(id)}`, (route) => route.abort());
  await openRow(page, OPENED_PAGE.page.title);
  await expect(page.locator("[data-reader]")).toContainText(READER_FAILED);
  await page.waitForLoadState("networkidle");
  expect(await stored(), "an Item whose page did not load stays new").toBe(false);
  await page.unroute(`**/api/v1/items/${String(id)}`);
  await closeReader(page);
  await expect(waiting).toBeVisible();
  await openRow(page, OPENED_PAGE.page.title);
  await expect(page.locator("[data-reader]")).toContainText(OPENED_PAGE.page.title);
  await expect.poll(stored, { message: "the open Item is opened" }).toBe(true);
  await closeReader(page);
  await expect(waiting).toBeVisible();
  await page.goto("/");
  await expect(rows(page).first()).toBeVisible();
  await expect(waiting).toHaveCount(0);
}
