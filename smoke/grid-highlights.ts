import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { KEEP_GROUP } from "../web/src/reader-text.ts";
import { itemDetail } from "./saved-item.ts";

const OLDER_LINE = "Start with a short recording.";
export const NEWEST_LINE =
  "Listen for the reflections in the back of the room before setting the gain. Compare each microphone from the same listening position and use the same passage from the rehearsal.";
const END = "Mark the position of each stand before the next take.";
export const QUOTE_COMMENT = [OLDER_LINE, NEWEST_LINE, END].join("\n\n");

export async function expectHighlightLine(row: Locator, narrow: boolean): Promise<void> {
  const quote = row.locator(".it-heading .it-title + .it-highlight");
  await expect(quote).toBeVisible();
  await expect(quote).toHaveText(NEWEST_LINE);
  const size = await quote.evaluate((node) => ({
    lines: Math.round(
      node.clientHeight / Number(getComputedStyle(node).lineHeight.replace("px", "")),
    ),
    clipped: node.scrollWidth > node.clientWidth,
  }));
  expect(size.lines).toBe(1);
  if (narrow) expect(size.clipped).toBe(true);
}

async function keepParagraphs(page: Page, start: number, end: number) {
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
  await page.getByRole("button", { name: KEEP_GROUP, exact: true }).click();
}

export async function keepGridHighlights(page: Page, id: number): Promise<void> {
  const row = page.locator(`article.it[data-key="${String(id)}"]`);
  await row.locator(".it-open").click();
  await keepParagraphs(page, 0, 0);
  await expect(row.locator(".it-highlight")).toHaveText(OLDER_LINE);
  await keepParagraphs(page, 1, 2);
  await expectHighlightLine(row, false);
}

export async function removeGridHighlights(page: Page, id: number): Promise<void> {
  const row = page.locator(`article.it[data-key="${String(id)}"]`);
  await row.locator(".it-open").click();
  await expect(page.locator(".rd-count")).toHaveText("2 comments · 1 kept");
  await expect(page.locator(".rd-share")).toHaveCSS("--kept", "0.5");
  await expect(page.locator(".rd-cm")).toHaveAttribute("aria-label", "Comments 2 of 2");
  const entries = page.locator(".reader .hl-entry");
  await entries.last().locator(".hl-remove").click();
  await expect(row.locator(".it-highlight")).toHaveText(OLDER_LINE);
  await entries.first().locator(".hl-remove").click();
  await expect(row.locator(".it-highlight")).toHaveCount(0);
}

export async function clearGridHighlights(page: Page, id: number): Promise<void> {
  const { highlights } = await itemDetail(page.request, id);
  await Promise.all(
    highlights.items.map(async (highlight) => {
      const removed = await page.request.delete(
        `/api/items/${String(id)}/highlights/${String(highlight.id)}`,
        {
          headers: { origin: new URL(page.url()).origin },
        },
      );
      expect(removed.status()).toBe(204);
    }),
  );
}
