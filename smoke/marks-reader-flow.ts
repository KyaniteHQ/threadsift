import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { MORE_LABEL } from "../web/src/reader-text.ts";
import { MARK_LABELS } from "../web/src/reading-text.ts";
import { backControl, rowOf } from "./address-items.ts";
import { heldGet, heldRequest } from "./held-reads.ts";
import { marksInTheList, viewLink } from "./marks-flow.ts";
import { afterTwoFrames, fontFile, reader } from "./reader-side-items.ts";
import { expectLine, readerSlot, storedProgress } from "./reading-progress-flow.ts";
import { itemStatus, markedElsewhere, savedItem } from "./saved-item.ts";
import { atViewport, menuEntry } from "./screen-checks.ts";

export const markedPage = (slug: string, title: string, paragraphs: number) => ({
  url: `https://marks.invalid/${slug}`,
  page: {
    markdown: Array.from(
      { length: paragraphs },
      () => "The owner can stop in the middle of a page that is long enough.",
    ).join("\n\n"),
    title,
  },
});

const FITTING = markedPage("fitting", "Fits on one screen", 10);

export const READ_THROUGH = markedPage("read-through", "Midway through a page", 60);

const READ_THROUGH_ALONE = "/?view=all&q=midway";

export const TALL = { width: 1280, height: 1200 };

const SAVE_PAUSE_MS = 1000;

export const MENU_MOVES_MS = 100;

const progressOf = (id: number) => (url: URL) =>
  url.pathname === `/api/items/${String(id)}/reading-progress`;

async function stored(page: Page, id: number) {
  const { readToEnd, readingProgress } = await itemStatus(page.request, id);

  return { readToEnd, readingProgress };
}

const UNREAD = { readToEnd: false, readingProgress: null };

export async function scrolledTo(page: Page, percent: number): Promise<void> {
  const slot = readerSlot(page);
  const [from, target] = await slot.evaluate(
    (element, part) => [
      element.scrollTop,
      Math.ceil(part * (element.scrollHeight - element.clientHeight)),
    ],
    percent / 100,
  );

  await slot.hover();
  await page.mouse.wheel(0, (target ?? 0) - (from ?? 0));
  await expect(slot).toHaveJSProperty("scrollTop", target);
}

async function markFromTheMenu(
  page: Page,
  name: string,
  passes: () => Promise<void> = () => Promise.resolve(),
): Promise<void> {
  const answered = page.waitForResponse(
    (answer) => answer.request().method() === "PUT" && answer.url().endsWith("/read"),
  );
  const more = page.getByRole("button", { name: MORE_LABEL, exact: true });

  await more.press("Enter");
  await passes();
  await menuEntry(page, name).press("Enter");
  await passes();
  await answered;
  await expect(more).toBeFocused();
}

async function openRow(page: Page, id: number): Promise<void> {
  await rowOf(page, id).getByRole("link").first().click();
  await expect(reader(page).locator(".rd-orig .md")).toBeVisible();
}

async function closed(page: Page): Promise<void> {
  await backControl(page).click();
  await expect(readerSlot(page)).toHaveCount(0);
}

async function unreadBeforeTheFonts(page: Page): Promise<void> {
  const id = await savedItem(page.request, FITTING);
  const fonts = heldGet();

  await markedElsewhere(page.request, id, true);
  await atViewport(page, TALL, async () => {
    await page.route(fontFile, fonts.hold);
    await page.goto(`/items/${String(id)}`);
    await expect(reader(page).locator(".rd-orig .md")).toBeVisible();
    await fonts.reached;
    await markFromTheMenu(page, MARK_LABELS.unread);
    fonts.release();
    await page.evaluate(() => document.fonts.ready.then(() => null));
    await afterTwoFrames(page);
    await closed(page);
  });
  await page.unroute(fontFile);
  expect(await stored(page, id), "the short Item marked before the fonts").toEqual(UNREAD);
}

async function readRowLeaves(page: Page): Promise<void> {
  const title = page.getByRole("link", { name: FITTING.page.title });

  await atViewport(page, TALL, async () => {
    await page.goto("/?q=fits");
    await title.click();
    await expect(reader(page).locator(".rd-orig .md")).toBeVisible();
    await expect(page.locator("article.it")).toHaveCount(0);
    await closed(page);
    await expect(page.locator(".lib-main")).toBeFocused();
  });
}

async function unreadBeforeTheRecord(page: Page, id: number): Promise<void> {
  await page.goto(READ_THROUGH_ALONE);
  await openRow(page, id);
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + SAVE_PAUSE_MS);
  await scrolledTo(page, 40);
  await markFromTheMenu(page, MARK_LABELS.unread, () => page.clock.runFor(MENU_MOVES_MS));
  await page.clock.runFor(SAVE_PAUSE_MS);
  await page.clock.resume();
  await closed(page);
  await expect(rowOf(page, id).locator(".it-dot")).toHaveAttribute("data-state", "unread");
  expect(await stored(page, id), "marked before the record left").toEqual(UNREAD);
}

async function unreadBehindAnOpenRecord(page: Page, id: number): Promise<void> {
  const first = heldRequest("PUT");

  await page.route(progressOf(id), first.hold, { times: 1 });
  await openRow(page, id);
  await scrolledTo(page, 20);
  await first.reached;
  await scrolledTo(page, 70);
  await page.clock.runFor(SAVE_PAUSE_MS);
  await markFromTheMenu(page, MARK_LABELS.unread);
  first.release();
  await closed(page);
  await expect(rowOf(page, id).locator(".it-dot")).toHaveAttribute("data-state", "unread");
  await expect.poll(() => stored(page, id)).toEqual(UNREAD);
}

async function refusedPercentLeavesAgain(page: Page, id: number): Promise<void> {
  const refused = page.waitForResponse((answer) => answer.status() === 503);

  await page.route(progressOf(id), (route) => route.fulfill({ status: 503, json: {} }), {
    times: 1,
  });
  await openRow(page, id);
  await scrolledTo(page, 40);
  await refused;
  await page.mouse.wheel(0, 1);
  await expect.poll(() => storedProgress(page, id)).toBe(40);
}

async function closesDuringAWrite(page: Page, id: number): Promise<void> {
  const first = heldRequest("PUT");

  await page.route(progressOf(id), first.hold, { times: 1 });
  await scrolledTo(page, 50);
  await first.reached;
  await scrolledTo(page, 70);
  await closed(page);
  await expect.poll(() => storedProgress(page, id)).toBe(70);
  first.release();
  await expect
    .poll(async () => {
      const percent = await storedProgress(page, id);

      await expectLine(rowOf(page, id), percent ?? 0);

      return percent;
    })
    .not.toBeNull();
}

async function lateRecordReachesStarted(page: Page, id: number): Promise<void> {
  const last = heldRequest("PUT");

  await openRow(page, id);
  await page.route(progressOf(id), last.hold, { times: 1 });
  await scrolledTo(page, 30);
  await closed(page);
  await last.reached;
  await viewLink(page, "started").click();
  await expect(rowOf(page, id)).toHaveCount(0);
  last.release();
  await expect(rowOf(page, id)).toBeVisible();
  await expectLine(rowOf(page, id), 30);
}

export async function marksFlow(page: Page): Promise<void> {
  await marksInTheList(page);
  await test.step("a short Item marked as unread while the fonts load stays unread", () =>
    unreadBeforeTheFonts(page));
  await test.step("a short Item read to its end by opening it leaves To read, and closing puts the focus on the list", () =>
    readRowLeaves(page));

  const id = await savedItem(page.request, READ_THROUGH);

  await markedElsewhere(page.request, id, true);
  await test.step("an Item marked as unread before the last scroll is recorded stays unread after the Reader closes", () =>
    unreadBeforeTheRecord(page, id));
  await rowOf(page, id).locator(".it-dot").click();
  await test.step("an Item marked as unread while one record is open and one waits stays unread", () =>
    unreadBehindAnOpenRecord(page, id));
  await test.step("a percent stored after the Library opened moves the Item into Started", () =>
    lateRecordReachesStarted(page, id));
  await test.step("a refused percent leaves again at the next scroll", () =>
    refusedPercentLeavesAgain(page, id));
  await test.step("a Reader that closes during a write stores its last percent, and the row shows what the Instance holds", () =>
    closesDuringAWrite(page, id));
}
