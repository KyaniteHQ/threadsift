import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { z } from "zod";

import { itemDetail, itemStatus } from "./saved-item.ts";

export const NEVER_OPENED = {
  url: "https://reader-never-opened.invalid/guides/untouched",
  page: { markdown: "A saved page that no step opens.", title: "Never opened" },
};

const SessionSchema = z.object({ database: z.string() });

const SHEET_SLOT = "dialog.sheet .reader-slot";

function rowOf(page: Page, id: number): Locator {
  return page.locator(`.it[data-key="${String(id)}"]`);
}

async function expectLine(row: Locator, percent: number): Promise<void> {
  const line = row.locator(".it-progress");

  await expect(line).toHaveCount(1);
  await expect
    .poll(async () => {
      const [lineBox, rowBox] = await Promise.all([line.boundingBox(), row.boundingBox()]);

      return lineBox === null || rowBox === null ? null : lineBox.width / rowBox.width;
    })
    .toBeCloseTo(percent / 100, 2);
}

async function expectNoLine(row: Locator): Promise<void> {
  await expect(row).toBeVisible();
  await expect(row.locator(".it-progress")).toHaveCount(0);
}

export async function storedProgress(page: Page, id: number): Promise<number | null> {
  return (await itemStatus(page.request, id)).readingProgress;
}

export async function checkReadingProgress(
  page: Page,
  ids: Readonly<{ opened: number; unopened: number }>,
  percent: number,
): Promise<void> {
  const browser = page.context().browser();
  if (browser === null) throw new Error("The reading progress check needs the page's browser");

  expect(await storedProgress(page, ids.unopened), "the Item no step opens").toBeNull();
  await expect.poll(() => storedProgress(page, ids.opened)).toBe(percent);
  await page.reload();
  await expectLine(rowOf(page, ids.opened), percent);
  await expectNoLine(rowOf(page, ids.unopened));

  const context = await browser.newContext({ baseURL: new URL(page.url()).origin });
  try {
    await context.addCookies(await page.context().cookies());
    const other = await context.newPage();
    await other.goto("/");
    await expectLine(rowOf(other, ids.opened), percent);
    await expectNoLine(rowOf(other, ids.unopened));
  } finally {
    await context.close();
  }
}

async function restoredSheet(page: Page, card: Locator): Promise<Locator> {
  const slot = page.locator(SHEET_SLOT);

  await card.click();
  await slot.locator(".rd-orig .md").waitFor();
  await expect(slot).not.toHaveJSProperty("scrollTop", 0);

  return slot;
}

function watchedWrites(page: Page): () => ReadonlyArray<string> {
  const bodies: Array<string> = [];

  page.on("request", (request) => {
    if (request.method() === "PUT" && request.url().includes("/reading-progress")) {
      bodies.push(request.postData() ?? "");
    }
  });

  return () => bodies;
}

async function holdOtherValue(page: Page, id: number, percent: number): Promise<void> {
  const { database } = SessionSchema.parse(await (await page.request.get("/api/session")).json());
  const { highlights } = await itemDetail(page.request, id);
  const held = await page.request.put(`/api/items/${String(id)}/reading-progress`, {
    data: { percent, database, revision: highlights.revisions.post },
    headers: { origin: new URL(page.url()).origin },
  });

  expect(held.status(), "a write from another browser").toBe(200);
}

export async function checkReopenWithoutScrolling(
  page: Page,
  card: Locator,
  id: number,
): Promise<void> {
  const otherBrowser = 80;

  await holdOtherValue(page, id, otherBrowser);
  await page.reload();
  const writes = watchedWrites(page);
  const slot = await restoredSheet(page, card);

  await page.keyboard.press("Escape");
  await expect(slot).toHaveCount(0);
  expect(await storedProgress(page, id), "the value another browser stored").toBe(otherBrowser);
  expect(writes(), "no write for an Item opened and closed without a scroll").toEqual([]);
}

export async function checkCloseRightAfterScrolling(
  page: Page,
  card: Locator,
  id: number,
): Promise<void> {
  const slot = await restoredSheet(page, card);
  const target = await slot.evaluate((s) => Math.floor(0.75 * (s.scrollHeight - s.clientHeight)));

  await slot.hover();
  await page.mouse.wheel(0, target - (await slot.evaluate((s) => s.scrollTop)));
  await expect(slot).toHaveJSProperty("scrollTop", target);
  await page.keyboard.press("Escape");
  await expect(slot).toHaveCount(0);
  await expect.poll(() => storedProgress(page, id)).toBe(75);
}
