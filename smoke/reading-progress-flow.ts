import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { z } from "zod";

import { ItemPageResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { READING_PROGRESS_MAX } from "../src/core/contract/reading-progress.ts";
import { itemDetail, itemStatus, markedItem, runOnDatabase, savedItem } from "./saved-item.ts";

export const NEVER_OPENED = {
  url: "https://reader-never-opened.invalid/guides/untouched",
  page: { markdown: "A saved page that no step opens.", title: "Never opened" },
};

const SENTENCE = "A short page needs no scroll.";

const shortItem = (slug: string, title: string) => ({
  url: `https://reader-${slug}.invalid/guides/${slug}`,
  page: { markdown: Array.from({ length: 24 }, () => SENTENCE).join(" "), title },
});

const SHORT_PAGE = shortItem("short", "Short page");

const LOST_BODY = shortItem("lost", "Lost body");

const TALL_VIEWPORT_HEIGHT = 1200;

const SessionSchema = z.object({ database: z.string() });

const RevisionSchema = z.object({ revision: z.number() });

export const readerSlot = (page: Page) => page.locator(".reader-slot");

export async function closeReader(page: Page): Promise<void> {
  await readerSlot(page).locator(".rd-back").press("Enter");
}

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

async function restoredReader(page: Page, card: Locator): Promise<Locator> {
  const slot = readerSlot(page);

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
  const { highlights, revision: itemRevision } = await itemDetail(page.request, id);
  const held = await page.request.put(`/api/items/${String(id)}/reading-progress`, {
    data: { percent, database, revision: highlights.revisions.post, itemRevision },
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
  const slot = await restoredReader(page, card);

  await closeReader(page);
  await expect(slot).toHaveCount(0);
  expect(await storedProgress(page, id), "the value another browser stored").toBe(otherBrowser);
  expect(writes(), "no write for an Item opened and closed without a scroll").toEqual([]);
}

const LATER_COPY = "A later copy of this page replaced the text while it was open.";

export async function checkTextReplaced(
  page: Page,
  card: Locator,
  id: number,
  saved: Readonly<{ url: string; page: { title: string; markdown: string } }>,
): Promise<void> {
  const slot = await restoredReader(page, card);
  const stored = await storedProgress(page, id);

  await slot.hover();
  await page.mouse.wheel(0, -200);
  await expect.poll(() => storedProgress(page, id)).not.toBe(stored);

  const writes = watchedWrites(page);
  const replaced = await page.request.post("/api/items", {
    data: {
      url: saved.url,
      page: { markdown: `${LATER_COPY}\n\n${saved.page.markdown}`, title: saved.page.title },
    },
    headers: { origin: new URL(page.url()).origin },
  });

  expect(replaced.ok(), "the Paste that replaces the text").toBe(true);
  await expect.poll(() => storedProgress(page, id)).toBeNull();
  const { highlights } = await itemDetail(page.request, id);
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(slot.locator(".rd-orig .md")).toContainText(LATER_COPY);
  await closeReader(page);
  await expect(slot).toHaveCount(0);
  expect(await storedProgress(page, id), "the progress the replacement cleared").toBeNull();
  expect(
    writes().filter(
      (body) => RevisionSchema.parse(JSON.parse(body)).revision === highlights.revisions.post,
    ),
    "no write names the replaced text",
  ).toEqual([]);
}

export async function checkCloseRightAfterScrolling(
  page: Page,
  card: Locator,
  id: number,
): Promise<void> {
  const slot = await restoredReader(page, card);
  const target = await slot.evaluate((s) => Math.floor(0.75 * (s.scrollHeight - s.clientHeight)));

  await slot.hover();
  await page.mouse.wheel(0, target - (await slot.evaluate((s) => s.scrollTop)));
  await expect(slot).toHaveJSProperty("scrollTop", target);
  await closeReader(page);
  await expect(slot).toHaveCount(0);
  await expect.poll(() => storedProgress(page, id)).toBe(75);
}

async function checkMarks(page: Page, id: number): Promise<void> {
  const { revision } = await itemStatus(page.request, id);
  const mark = async (read: boolean, itemRevision: number) =>
    (await markedItem(page.request, id, { read, itemRevision })).status();
  const stored = async () => {
    const { readToEnd, readingProgress } = await itemStatus(page.request, id);

    return { readToEnd, readingProgress };
  };

  const toRead = async () => {
    const read = await page.request.get("/api/items?view=to-read");

    return ItemPageResponseSchema.parse(await read.json()).items.some((item) => item.id === id);
  };

  await page.goto("/");
  await expectLine(rowOf(page, id), READING_PROGRESS_MAX);
  expect(await toRead(), "To read holds a Read Item").toBe(false);
  expect(await mark(false, revision), "a mark as unread").toBe(200);
  expect(await stored(), "the Item marked as unread").toEqual({
    readToEnd: false,
    readingProgress: null,
  });
  expect(await toRead(), "To read holds the Item marked as unread").toBe(true);
  await page.reload();
  await expectNoLine(rowOf(page, id));
  expect(await mark(true, revision), "a mark made before the last one").toBe(409);
  expect(await mark(true, revision + 1), "a mark as read").toBe(200);
  expect(await stored(), "the Item marked as read").toEqual({
    readToEnd: true,
    readingProgress: null,
  });
}

export async function checkMissingBodyNotRead(page: Page): Promise<void> {
  const viewport = page.viewportSize();

  if (viewport === null) throw new Error("The missing body check needs a viewport");

  const lost = await savedItem(page.request, LOST_BODY);
  const short = await savedItem(page.request, SHORT_PAGE);

  await expect
    .poll(async () => (await itemDetail(page.request, lost)).postText, {
      message: "the text of the Item that loses its file",
    })
    .not.toBeNull();
  await runOnDatabase(
    `update items set post_text = null, post_text_key = 'items/${String(lost)}/post-gone' where id = ${String(lost)}`,
  );
  await page.setViewportSize({ width: viewport.width, height: TALL_VIEWPORT_HEIGHT });
  try {
    await page.goto(`/items/${String(lost)}`);
    await expect(
      page.locator(".reader .rd-title", { hasText: LOST_BODY.page.title }),
    ).toBeVisible();
    await page.goto(`/items/${String(short)}`);
    await expect(page.locator(".reader .rd-orig .md")).toBeVisible();
    await expect
      .poll(() => storedProgress(page, short), { message: "the short Item that holds text" })
      .toBe(READING_PROGRESS_MAX);
    expect(
      await storedProgress(page, lost),
      "the Item whose stored text file is missing",
    ).toBeNull();
    await checkMarks(page, short);
  } finally {
    await page.setViewportSize(viewport);
  }
}
