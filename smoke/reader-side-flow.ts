import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { STORAGE_KEY } from "../design/system/settings.ts";
import {
  COMMENTS_TITLE,
  NOTE_TITLE,
  SECTION_TITLES,
  SUMMARY_LABEL,
} from "../src/core/contract/reader-text.ts";
import {
  HINT_PANE,
  HINT_PANE_CONTENTS,
  NO_HIGHLIGHTS,
  NOTE_SAVE,
  RELATED,
} from "../web/src/reader-text.ts";
import { heldGet } from "./held-reads.ts";
import {
  draftKeptPerEditor,
  headingsListed,
  headingsWithinBudget,
  keysFocusNoteAndContents,
  noteKeyScrolls,
  oneSectionHasNoContents,
  titleKeepsItsPlace,
} from "./reader-side-headings.ts";
import {
  BARE_THREAD,
  CURRENT,
  FIRST_NOTE,
  HEADED_PAGE,
  LONG_PAGE,
  MANY_PAGE,
  PLACE_PAGE,
  REASON,
  REPLY,
  SECOND_NOTE,
  THREAD,
  SIDE_VIEWPORT,
  afterTwoFrames,
  contents,
  entry,
  heightOf,
  hint,
  holdDetail,
  noteField,
  openFromList,
  reader,
} from "./reader-side-items.ts";
import { relatedItem, savedItem } from "./saved-item.ts";
import { atViewport } from "./screen-checks.ts";
import { checkPostReadingOptions } from "./style-choices.ts";

async function contentsFollowsReading(page: Page, id: number): Promise<void> {
  await page.goto(`/items/${String(id)}`);

  const related = reader(page).getByRole("heading", { name: RELATED.title });

  await expect(contents(page).getByRole("button")).toHaveText([
    SUMMARY_LABEL,
    SECTION_TITLES.article,
    RELATED.title,
  ]);
  await expect(entry(page, SUMMARY_LABEL)).toHaveAttribute(...CURRENT);
  await expect(related).not.toBeInViewport();
  await expect(reader(page).locator(".rd-side")).toContainText(NO_HIGHLIGHTS);

  const address = page.url();

  await entry(page, RELATED.title).click();
  await expect(related).toBeFocused();
  await expect(related).toBeInViewport();
  await expect(entry(page, RELATED.title)).toHaveAttribute(...CURRENT);
  await expect(entry(page, SUMMARY_LABEL)).not.toHaveAttribute("aria-current");

  await entry(page, SECTION_TITLES.article).click();
  await expect(entry(page, SECTION_TITLES.article)).toHaveAttribute(...CURRENT);
  await expect(page).toHaveURL(address);
}

async function noteSaveWhileSaving(page: Page, id: number): Promise<void> {
  const note = page.getByRole("textbox", { name: NOTE_TITLE, exact: true });
  const save = page.getByRole("button", { name: NOTE_SAVE, exact: true });
  const writes = (url: URL) => url.pathname === `/api/items/${String(id)}/note`;
  const held = Promise.withResolvers<void>();

  await expect(save).toHaveCount(0);
  await note.fill(FIRST_NOTE);
  await expect(save).toBeVisible();

  await page.route(writes, async (route) => {
    await held.promise;
    await route.fallback();
  });

  try {
    await save.click();
    await expect(save).toHaveCount(0);
    await note.fill(SECOND_NOTE);
    await expect(save).toHaveCount(0);
    held.resolve();
    await expect(save).toBeVisible();
    await expect(note).toHaveValue(SECOND_NOTE);
  } finally {
    held.resolve();
    await page.unroute(writes);
  }

  await note.fill(FIRST_NOTE);
  await expect(save).toHaveCount(0);
}

async function savedNoteKeepsItsBox(page: Page, open: number): Promise<void> {
  const note = noteField(page);

  await page.keyboard.press("Escape");
  await expect(note).not.toBeFocused();
  await expect(note).toHaveValue(FIRST_NOTE);
  expect(await heightOf(note), "a saved Note keeps its box").toBeGreaterThanOrEqual(open);
}

const POST_TEXT_MODULE = /\/assets\/PostText-[^/]+\.js$/u;

const FONT_FILES = /\.woff2$/u;

const postTextModule = (url: URL) => POST_TEXT_MODULE.test(url.pathname);

const fontFile = (url: URL) => FONT_FILES.test(url.pathname);

async function barWaitsForContents(page: Page, id: number): Promise<void> {
  const held = heldGet();
  const button = reader(page).locator(".rd-bar .rd-cm");

  const answered = page.waitForResponse(
    (answer) => new URL(answer.url()).pathname === `/api/items/${String(id)}`,
  );

  await page.route(postTextModule, held.hold);

  try {
    await page.goto(`/items/${String(id)}`);
    await answered;
    await afterTwoFrames(page);
    await expect(button).toBeVisible();
    await expect(hint(page)).toHaveText(HINT_PANE);
    await expect(contents(page)).toHaveCount(0);
    held.release();
    await expect(contents(page)).toBeVisible();
    await expect(button).toHaveCount(0);
    await expect(hint(page)).toHaveText(HINT_PANE_CONTENTS);
  } finally {
    held.release();
    await page.unroute(postTextModule, held.hold);
  }
}

async function jumpKeepsItsPlace(page: Page, id: number): Promise<void> {
  const summary = reader(page).getByRole("heading", { name: SUMMARY_LABEL, exact: true });
  const fonts = heldGet();

  await page.goto(`/items/${String(id)}`);
  await expect(contents(page)).toBeVisible();
  await reader(page).locator(".md p").nth(30).scrollIntoViewIfNeeded();
  await expect(summary).not.toBeInViewport();
  await page.route(fontFile, fonts.hold);

  try {
    await page.reload({ waitUntil: "commit" });
    await expect(contents(page)).toBeVisible();
    await entry(page, SUMMARY_LABEL).click();
    fonts.release();
    await page.evaluate(() => document.fonts.ready);
    await afterTwoFrames(page);
    await expect(summary).toBeInViewport();
  } finally {
    fonts.release();
    await page.unroute(fontFile, fonts.hold);
  }
}

async function commentsJumpWhileLoading(
  page: Page,
  opened: Readonly<{ from: number; id: number; title: string }>,
): Promise<void> {
  const held = holdDetail(page, opened.id);
  const button = reader(page).locator(".rd-bar .rd-cm");

  await page.goto(`/items/${String(opened.from)}`);
  await expect(reader(page).locator(".rd-nt")).toBeVisible();
  await held.hold();

  try {
    await openFromList(page, opened.title);
    await expect(button).toBeVisible();
    await button.click();
    held.release();
    await expect(reader(page).locator(".rd-comments h3")).toBeFocused();
    await expect(button).toHaveCount(0);
  } finally {
    await held.drop();
  }
}

async function contentsListsComments(page: Page, id: number): Promise<void> {
  await page.goto(`/items/${String(id)}`);

  await expect(entry(page, COMMENTS_TITLE)).toContainText("2 of 3");
  await expect(reader(page).locator(".rd-cm")).toHaveCount(0);
  await expect(reader(page).locator(".rel, .rd-comments").first()).toHaveClass("rel");
  await checkPostReadingOptions(page);
  await entry(page, COMMENTS_TITLE).focus();
}

async function expectOneColumn(page: Page, id: number): Promise<void> {
  await page.goto(`/items/${String(id)}`);

  await expect(reader(page).locator(".rd-comments")).toContainText(REPLY);
  await expect(reader(page).locator(".rd-cm")).toHaveCount(1);
  await expect(contents(page)).toHaveCount(0);
  await expect(reader(page).locator(".rd-comments, .rd-hl").last()).toHaveClass("rd-hl");
}

async function inSheet(page: Page, steps: () => Promise<void>): Promise<void> {
  const stored = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);

  await page.evaluate(
    ([key, value]) => {
      localStorage.setItem(key, value);
    },
    [STORAGE_KEY, JSON.stringify({ layout: "grid" })] as const,
  );

  try {
    await steps();
  } finally {
    await page.evaluate(
      ([key, value]) => {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      },
      [STORAGE_KEY, stored] as const,
    );
  }
}

export async function readerSideColumn(page: Page): Promise<void> {
  const article = await savedItem(page.request, LONG_PAGE);
  const thread = await savedItem(page.request, THREAD);
  const headed = await savedItem(page.request, HEADED_PAGE);
  const many = await savedItem(page.request, MANY_PAGE);
  const bare = await savedItem(page.request, BARE_THREAD);
  const place = await savedItem(page.request, PLACE_PAGE);

  await relatedItem(article, thread, REASON);
  await relatedItem(thread, article, REASON);

  await atViewport(page, SIDE_VIEWPORT, async () => {
    await test.step("the title of an Item opened from its row keeps its place while the detail loads and the text makes the Reader scroll", () =>
      titleKeepsItsPlace(page, { from: thread, id: article, title: LONG_PAGE.digest.title }));
    await test.step("the bar's Comments button, pressed while the Item loads, still reaches the comments once Contents takes its place", () =>
      commentsJumpWhileLoading(page, { from: article, id: thread, title: THREAD.digest.title }));

    await test.step("the bar keeps its Comments button and its key hint until Contents is drawn, while the text's module loads", () =>
      barWaitsForContents(page, thread));
    await test.step("a Contents entry chosen before the saved place returns keeps the Reader where the jump put it", () =>
      jumpKeepsItsPlace(page, place));

    const open =
      await test.step("a page's headings are listed under its text by their text, each deeper level indented and scrolled to without changing the address, and an empty Note is one line", () =>
        headingsListed(page, headed));

    await test.step("the keys n and c focus the Note and the marked Contents entry, and the key hint names them", () =>
      keysFocusNoteAndContents(page));
    await test.step("a level of headings is listed whole, a deeper level only within 12 entries, and Contents scrolls in its own box", () =>
      headingsWithinBudget(page, many));
    await test.step("an Item with one section shows no Contents and keeps the bar's Comments button", () =>
      oneSectionHasNoContents(page, bare));
    await test.step("Contents lists a long page's sections with the Related Items last, marks the one being read and moves to a section without changing the address", () =>
      contentsFollowsReading(page, article));
    await test.step("a Note's Save shows only for unsaved text and returns for text typed during a save, and a saved Note keeps its box", async () => {
      await noteSaveWhileSaving(page, article);
      await savedNoteKeepsItsBox(page, open);
    });
    await test.step("a Reader's unsaved Note text comes back after a reload when a second Reader opened from it goes back to the saved Note, and a read again shows a newer Note in a clean editor and keeps unsaved text in another, whose save then meets the newer Note", () =>
      draftKeptPerEditor(page, many));
    await test.step("the Sheet keeps one column with the bar's Comments button and the Highlights list after the comments", () =>
      inSheet(page, () => expectOneColumn(page, thread)));
    await test.step("the key n scrolls the whole Note into view in the Sheet", () =>
      inSheet(page, () => noteKeyScrolls(page, place)));
    await test.step("a thread's Contents lists Comments with its counts after the Related Items and the bar has no Comments button", () =>
      contentsListsComments(page, thread));
  });
  await test.step("a focused Contents entry gives focus to the bar's first button when the window narrows", async () => {
    await expect(reader(page).locator(".rd-act").first()).toBeFocused();
    await expectOneColumn(page, thread);
  });
}
