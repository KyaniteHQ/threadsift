import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { SETTINGS } from "../web/src/access-text.ts";
import { HIGHLIGHT_LABEL } from "../web/src/reader-text.ts";
import { rowOf } from "./address-items.ts";
import { closeReader } from "./reading-progress-flow.ts";

const OLDER_LINE = "Start with a short recording.";
export const NEWEST_LINE =
  "Listen for the reflections in the back of the room before setting the gain. Compare each microphone from the same listening position and use the same passage from the rehearsal.";
const END = "Mark the position of each stand before the next take.";
export const QUOTE_COMMENT = [OLDER_LINE, NEWEST_LINE, END].join("\n\n");

export async function expectHighlightLine(row: Locator, narrow: boolean): Promise<void> {
  const quote = row.locator(".it-highlight > q");
  await expect(quote).toBeVisible();
  await expect(quote).toHaveText(NEWEST_LINE);
  const size = await quote.evaluate((node) => ({
    lines: Math.round(
      node.clientHeight / Number(getComputedStyle(node).lineHeight.replace("px", "")),
    ),
    clipped: node.scrollHeight > node.clientHeight + 1,
  }));
  expect(size.lines).toBeLessThanOrEqual(2);
  if (narrow) expect(size.clipped).toBe(true);
}

async function selectParagraphs(page: Page, start: number, end: number): Promise<void> {
  const body = page.locator('.reader .md[data-target="c2"]');
  await body.locator("p").nth(end).scrollIntoViewIfNeeded();
  await body.evaluate(
    (node, positions) => {
      const paragraphs = node.querySelectorAll("p");
      const range = document.createRange();
      range.selectNodeContents(paragraphs.item(positions.start));
      range.setEndAfter(paragraphs.item(positions.end).lastChild ?? paragraphs.item(positions.end));
      const selection = document.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    },
    { start, end },
  );
}

async function keepParagraphs(page: Page, start: number, end: number): Promise<void> {
  await selectParagraphs(page, start, end);
  await page.getByRole("button", { name: HIGHLIGHT_LABEL, exact: true }).click();
}

async function copiesTheSelection(page: Page): Promise<void> {
  const context = page.context();

  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: new URL(page.url()).origin,
  });
  await selectParagraphs(page, 0, 0);
  await page.getByRole("button", { name: SETTINGS.copy, exact: true }).click();
  await expect(page.getByRole("button", { name: SETTINGS.copied, exact: true })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(OLDER_LINE);
  await context.clearPermissions();
}

export async function keepRowHighlights(page: Page, id: number): Promise<void> {
  const row = rowOf(page, id);
  await row.locator(".it-open").click();
  await copiesTheSelection(page);
  await keepParagraphs(page, 0, 0);
  await expect(row.locator(".it-highlight")).toHaveText(OLDER_LINE);
  await keepParagraphs(page, 1, 2);
  await closeReader(page);
  await expectHighlightLine(row, false);
}

export async function removeRowHighlights(page: Page, id: number): Promise<void> {
  const row = rowOf(page, id);
  await row.locator(".it-open").click();
  await expect(page.locator(".rd-count")).toHaveText("2 comments, 1 kept");
  const entries = page.locator(".reader .hl-entry");
  await entries.last().locator(".hl-remove").click();
  await expect(row.locator(".it-highlight")).toHaveText(OLDER_LINE);
  await entries.first().locator(".hl-remove").click();
  await expect(row.locator(".it-highlight")).toHaveCount(0);
  await closeReader(page);
}
