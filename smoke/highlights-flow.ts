import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { PAGE_SIZE } from "../src/core/contract/paging.ts";
import { NOTE_TITLE } from "../src/core/contract/reader-text.ts";
import { HIGHLIGHTS_PAGE } from "../web/src/highlights-page-text.ts";
import { DELETE_CONFIRM, DELETE_LABEL, REMOVE_GROUP } from "../web/src/reader-text.ts";
import { LIBRARY_LINK, LOAD_MORE } from "../web/src/text.ts";
import { HIGHLIGHTS, NOTE, keepHighlightsAndNote, sentence } from "./highlights-seed.ts";
import { libraryHeader } from "./library-header.ts";
import { itemDetail } from "./saved-item.ts";
import {
  atPhoneWidth,
  expectNoSidewaysScroll,
  expectScrollEnded,
  openFromMasthead,
} from "./screen-checks.ts";

const highlightAddress = (item: number, highlight: string): string =>
  `/api/items/${String(item)}/highlights/${highlight}`;

async function whileDeleteHeld(
  page: Page,
  address: string,
  act: () => Promise<void>,
): Promise<void> {
  const pattern = `**${address}`;
  const { promise: held, resolve: release } = Promise.withResolvers<void>();

  await page.route(pattern, async (route) => {
    if (route.request().method() === "DELETE") await held;
    await route.continue();
  });

  const removed = page.waitForResponse(
    (response) => response.url().endsWith(address) && response.request().method() === "DELETE",
  );

  await act();
  release();
  await removed;
  await page.unroute(pattern);
}

async function entryId(entry: Locator): Promise<string> {
  const id = await entry.getAttribute("data-highlight");

  if (id === null) throw new Error("A Highlights list entry has no data-highlight");

  return id;
}

async function removeKeepingMovedFocus(page: Page, item: number, mark: Locator, highlight: number) {
  const note = page.getByRole("textbox", { name: NOTE_TITLE, exact: true });

  await whileDeleteHeld(page, highlightAddress(item, String(highlight)), async () => {
    await mark.click();
    await page.getByRole("button", { name: REMOVE_GROUP, exact: true }).click();
    await note.focus();
  });
  await expect(mark).toHaveCount(0);
  await expect(note).toBeFocused();

  const listed = page.locator(".reader .hl-entry");
  const entryOf = (id: string) => page.locator(`.reader .hl-entry[data-highlight="${id}"]`);
  const focusedInRow = await entryId(listed.first());

  await whileDeleteHeld(page, highlightAddress(item, focusedInRow), async () => {
    await entryOf(focusedInRow).locator("button.btn").click();
    await entryOf(focusedInRow).locator("button.hl-quote").focus();
  });
  await expect(entryOf(focusedInRow)).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(true);

  const unmoved = await entryId(listed.first());
  const neighbour = await entryId(listed.nth(1));

  await whileDeleteHeld(page, highlightAddress(item, unmoved), () =>
    entryOf(unmoved).locator("button.btn").click(),
  );
  await expect(entryOf(unmoved)).toHaveCount(0);
  await expect(entryOf(neighbour).locator("button.btn")).toBeFocused();
}

async function expectKindCounts(page: Page, item: number): Promise<void> {
  const announced = (text: string) => page.getByText(text, { exact: true });
  const { note, highlights } = await itemDetail(page.request, item);
  const kept = String(highlights.items.length);

  await page.goto("/highlights");
  await expect(announced(`${kept} highlights, 1 note`)).toBeAttached();
  await page
    .getByRole("searchbox", { name: HIGHLIGHTS_PAGE.searchLabel, exact: true })
    .fill("opens");
  await expect(
    announced(
      `1 matching “opens”, ${String(highlights.items.length + 1)} highlights and notes in the library`,
    ),
  ).toBeAttached();

  const cleared = await page.request.put(`/api/items/${String(item)}/note`, {
    headers: await libraryHeader(page.request),
    data: { body: "", revision: note.revision },
  });

  expect(cleared.status()).toBe(200);
  await page.goto("/highlights");
  await expect(announced(`${kept} highlights`)).toBeAttached();
  await page.goto(`/items/${String(item)}`);
}

export async function highlightsFlow(page: Page): Promise<void> {
  const { item, oldestHighlight } = await keepHighlightsAndNote(page);

  await openFromMasthead(page, HIGHLIGHTS_PAGE.masthead);
  await expect(page).toHaveURL(/\/highlights$/u);
  await expect(page).toHaveTitle("Highlights, Threadsift");
  await expect(
    page.getByRole("heading", { level: 1, name: HIGHLIGHTS_PAGE.title, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(`${String(HIGHLIGHTS)} highlights, 1 note`, { exact: true }),
  ).toBeAttached();

  const entries = page.locator(".hp-entry");

  await expect(entries).toHaveCount(PAGE_SIZE);
  await expect(entries.first().locator("b")).toHaveText(HIGHLIGHTS_PAGE.kindNote);
  await expect(entries.first()).toContainText(NOTE);
  await expect(entries.nth(1)).toContainText(sentence(1));

  await page.getByRole("button", { name: LOAD_MORE, exact: true }).click();
  await expect(entries).toHaveCount(HIGHLIGHTS + 1);
  await expect(entries.last()).toContainText(sentence(HIGHLIGHTS));
  await expect(page.getByRole("button", { name: LOAD_MORE, exact: true })).toHaveCount(0);

  await entries.last().getByRole("link").click();
  await expect(page).toHaveURL(
    new RegExp(`/items/${String(item)}\\?highlight=${String(oldestHighlight)}$`, "u"),
  );

  const mark = page.locator(`.reader mark[data-highlights~="${String(oldestHighlight)}"]`);

  await expect(mark).toContainText(sentence(HIGHLIGHTS));
  await expect(mark).toBeFocused();
  await expect(mark).toBeInViewport();
  await expectScrollEnded(page.locator(".reader-slot"));

  await page.goto("/highlights");
  await atPhoneWidth(page, async () => {
    await expect(entries).toHaveCount(PAGE_SIZE);
    await expectNoSidewaysScroll(page);
  });

  await page.goto(`/items/${String(item)}`);
  await expect(mark).toBeInViewport();
  await removeKeepingMovedFocus(page, item, mark, oldestHighlight);
  await expectKindCounts(page, item);
  await page.getByRole("button", { name: DELETE_LABEL, exact: true }).click();
  await page.getByRole("button", { name: DELETE_CONFIRM, exact: true }).click();
  await expect(page).not.toHaveURL(new RegExp(`/items/${String(item)}`, "u"));
  await page.goto("/highlights");
  await expect(
    page.getByRole("heading", { name: HIGHLIGHTS_PAGE.emptyHeading, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("main").getByRole("link", { name: LIBRARY_LINK, exact: true }),
  ).toBeVisible();
}
