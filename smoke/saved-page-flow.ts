import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { NOTE_TITLE } from "../src/core/contract/reader-text.ts";
import { READING_PROGRESS_MAX } from "../src/core/contract/reading-progress.ts";
import {
  ADD_LABEL,
  CARD_TITLES,
  EMPTY_LIST,
  PASTE_LABEL,
  SEARCH_LABEL,
} from "../web/src/base/text.ts";
import { HIGHLIGHT_LABEL, NOTE_SAVE } from "../web/src/reader/reader-text.ts";
import { ARTICLE_LENGTH_FILLER, itemDetail, itemStatus, readyItem } from "./saved-item.ts";
import { fontsLoaded } from "./screen-checks.ts";

const ADD_BUTTON = new RegExp(`^(${ADD_LABEL}|${EMPTY_LIST.add})$`, "u");

const X_LINK = "https://x.com/someone/status/1234567890";

const X_ROW = "x.com/i/status/1234567890";

const SAVED_PAGE = {
  url: "https://example.com/guides/backing-up-sqlite",
  title: "Backing up SQLite",
};

const PARAGRAPHS = [
  "Copying the database file while the writer is busy can tear a page.",
  "Take the copy with the online backup command instead.",
  ARTICLE_LENGTH_FILLER,
];

const NOTE_WORD = "quillwort";

const UNSAVED_NOTE = "Typed and not saved yet.";

const LONG_PAGE = {
  url: "https://example.com/guides/a-long-read",
  page: {
    title: "A long read",
    markdown: Array.from(
      { length: 60 },
      (_unused, at) =>
        `Paragraph ${String(at + 1)} of a long page, which the owner reads over more than one visit.`,
    ).join("\n\n"),
  },
};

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

async function pasteLink(page: Page, link: string): Promise<void> {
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

  await page.goto("/?view=all");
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

export async function keptNoteAndHighlight(page: Page): Promise<Kept> {
  const firstNote = `Read the ${NOTE_WORD} first.`;
  const note = `Read the ${NOTE_WORD} first, then the rest.`;
  const [removed = "", quote = ""] = PARAGRAPHS;
  const id = await readyItem(page.request, {
    url: SAVED_PAGE.url,
    page: { markdown: PARAGRAPHS.join("\n\n"), title: SAVED_PAGE.title, author: "Ada Example" },
  });
  const highlights = page.locator(".reader .hl-entry:visible");
  const field = page.getByRole("textbox", { name: NOTE_TITLE, exact: true });

  await page.goto("/?view=all");
  await openRow(page, SAVED_PAGE.title);
  await expect(page.locator(".reader:visible")).toContainText(removed);
  await field.fill(UNSAVED_NOTE);
  await page.reload();
  await expect(field, "the Note draft after a reload").toHaveValue(UNSAVED_NOTE);
  expect((await itemDetail(page.request, id)).note.body, "the Note before a save").toBeNull();
  expect(await saveNote(page, firstNote), `the save of the Note "${firstNote}"`).toBe(200);
  expect(await saveNote(page, note), `the save of the Note "${note}"`).toBe(200);
  await keepParagraph(page, 0);
  await expect(highlights).toHaveCount(1);
  await keepParagraph(page, 1);
  await expect(highlights).toHaveCount(2);
  await highlights.filter({ hasText: removed }).locator(".hl-remove").click();
  await expect(highlights).toHaveCount(1);
  await page.reload();
  await expect(highlights).toHaveCount(1);
  await expect(highlights).toContainText(quote);
  await expect(field).toHaveValue(note);

  return { note, quote };
}

export async function searchFindsNote(page: Page): Promise<void> {
  await page.goto("/?view=all");
  await page.getByLabel(SEARCH_LABEL, { exact: true }).fill(NOTE_WORD);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText(SAVED_PAGE.title);
}

export async function readLongPage(page: Page): Promise<void> {
  const id = await readyItem(page.request, LONG_PAGE);
  const row = rowOf(page, id);
  const slot = page.locator(".reader-slot:visible");
  const text = slot.locator(".rd-orig .md");
  const progress = async () => (await itemStatus(page.request, id)).readingProgress;
  const place = () =>
    slot.evaluate((element) => element.scrollTop / (element.scrollHeight - element.clientHeight));

  await page.goto("/?view=all");
  await row.getByRole("link").first().click();
  await expect(text).toBeVisible();
  await fontsLoaded(page);

  const half = await slot.evaluate((element) =>
    Math.floor((element.scrollHeight - element.clientHeight) / 2),
  );

  await slot.hover();
  await page.mouse.wheel(0, half);
  await expect(slot).toHaveJSProperty("scrollTop", half);

  const left = await place();

  await closeReader(page);
  await expect.poll(progress, { message: "the progress part way down" }).toBeGreaterThan(0);

  const kept = await progress();

  expect(kept).toBeLessThan(READING_PROGRESS_MAX);
  await page.reload();
  await expect(row.locator(".it-progress")).toHaveCount(1);
  await row.getByRole("link").first().click();
  await expect(text).toBeVisible();
  await expect.poll(place, { message: "the reading place of before" }).toBeCloseTo(left, 1);
  expect(await progress(), "the progress after reopening").toBe(kept);
  await slot.hover();
  await page.mouse.wheel(0, 100_000);
  await expect
    .poll(progress, { message: "the progress at the end of the page" })
    .toBe(READING_PROGRESS_MAX);
  expect((await itemStatus(page.request, id)).readToEnd, "the Item is Read").toBe(true);
  await closeReader(page);
  await expect(row).toHaveClass(/\bit-read\b/u);
}
