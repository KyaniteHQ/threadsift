import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { z } from "zod";

import { STORAGE_KEY } from "../design/system/settings.ts";
import { EXPAND_READER, PASTE_OPEN } from "../web/src/reader-text.ts";
import { CLOSE_LABEL, DISMISS_LABEL, RETRY_LABEL, NOTICES, noticeDetail } from "../web/src/text.ts";
import { LONG_PAGE } from "./reader-side-items.ts";
import {
  NEVER_OPENED,
  checkCloseRightAfterScrolling,
  checkReadingProgress,
  checkMissingBodyNotRead,
  checkReopenWithoutScrolling,
  checkTextReplaced,
  storedProgress,
} from "./reading-progress-flow.ts";
import { ownUrls, removedItem, savedItem, whileRestoreHolds } from "./saved-item.ts";
import { pasteLink } from "./saved-page-flow.ts";
import { checkReducedMotion, motionOf, supportsMotion, watchMotion } from "./view-transition.ts";

const HALF = 50;

const MOTION_ITEM = {
  url: "https://reader-motion.invalid/guides/motion",
  page: { markdown: LONG_PAGE.page.markdown, title: "Opening from a card" },
  digest: {
    title: "Opening from a card",
    topic: "Reading",
    tags: ["motion"],
    summary: "The card grows into the Reader.\nClosing runs it back.",
    keyPoints: ["The title moves with the card"],
  },
};

async function expandGridReader(page: Page, card: Locator): Promise<void> {
  const viewport = page.viewportSize();
  if (viewport === null) throw new Error("Grid smoke requires a viewport");
  const root = page.locator(".app");
  const expand = page.getByRole("button", { name: EXPAND_READER, exact: true });
  const resize = (width: number) => page.setViewportSize({ width, height: viewport.height });
  await resize(1079);
  await card.click();
  await expect(root).toHaveAttribute("data-reader", "page");
  await expect(expand).toHaveCount(0);
  await resize(1080);
  await expect(root).toHaveAttribute("data-reader", "sheet");
  const title = page.getByRole("heading", { name: MOTION_ITEM.page.title, exact: true });
  const readerDialog = page.getByRole("dialog").filter({ has: title });
  await expect(readerDialog).toHaveCount(1);
  const address = page.url();
  const navigation = () =>
    page.evaluate(() => ({
      entries: history.length,
      storage: Object.entries(localStorage),
    }));
  const before = await navigation();
  await expand.click();
  await expect(root).toHaveAttribute("data-reader", "page");
  await expect(title).toBeFocused();
  await expect(readerDialog).toHaveCount(0);
  await expect(page).toHaveURL(address);
  expect(await navigation()).toEqual(before);
  await resize(1079);
  await expect(root).toHaveAttribute("data-bp", /\bmedium\b/u);
  await expect(root).toHaveAttribute("data-reader", "page");
  await resize(1080);
  await expect(root).not.toHaveAttribute("data-bp", /\bmedium\b/u);
  await expect(root).toHaveAttribute("data-reader", "page");
  await page.goBack();
  await expect(page).toHaveURL(/\/$/u);
  await page.goForward();
  await expect(page).toHaveURL(address);
  await expect(page.locator("dialog.sheet:modal .rd-title")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/$/u);
  await resize(viewport.width);
}

const StoredPlacesSchema = z.object({
  places: z.array(z.tuple([z.number(), z.record(z.string(), z.unknown())])),
});

async function savedPlace(page: Page, itemId: number) {
  const stored = await page.evaluate(() => sessionStorage.getItem("threadsift:reading-places"));
  if (stored === null) return null;

  return (
    StoredPlacesSchema.parse(JSON.parse(stored)).places.find(([id]) => id === itemId)?.[1] ?? null
  );
}

async function closeScrolledSheet(page: Page, itemId: number): Promise<void> {
  const slot = page.locator("dialog.sheet .reader-slot");
  const close = slot.getByRole("button", { name: CLOSE_LABEL, exact: true });

  await slot.locator(".rd-orig .md").waitFor();
  const readingPosition = await slot.evaluate((s) =>
    Math.floor((s.scrollHeight - s.clientHeight) / 2),
  );
  await slot.hover();
  await page.mouse.wheel(0, readingPosition);
  await expect(slot).toHaveJSProperty("scrollTop", readingPosition);
  const bar = slot.locator(".rd-bar");
  const progress = bar.locator(".rd-progress");
  const fraction = await slot.evaluate((s) => s.scrollTop / (s.scrollHeight - s.clientHeight));
  const width = await bar.evaluate((b) => b.getBoundingClientRect().width);
  await expect
    .poll(
      () => progress.evaluate((p, barWidth) => p.getBoundingClientRect().width / barWidth, width),
      {
        message: "the progress line matches the fraction of the Item scrolled",
      },
    )
    .toBeCloseTo(fraction, 2);
  await expect.poll(() => savedPlace(page, itemId)).not.toBeNull();
  await expect.poll(() => storedProgress(page, itemId)).toBe(HALF);
  const whileReading = await savedPlace(page, itemId);

  await close.focus();
  await expect(close).toBeFocused();
  expect(
    await slot.evaluate((element) => element.scrollTop),
    "focus on Close keeps the reading place",
  ).toBe(readingPosition);
  await expect(close).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Enter");
  await expect(slot).toHaveCount(0);
  expect(await savedPlace(page, itemId)).toEqual(whileReading);
}

async function checkGridSheet(
  page: Page,
  ids: Readonly<{ opened: number; unopened: number }>,
  card: Locator,
): Promise<void> {
  await test.step("focusing Close keeps the Sheet scrolled and closing it preserves the saved reading place", () =>
    closeScrolledSheet(page, ids.opened));
  await test.step("an Item read to half shows a line at half on its card after a reload and in a second browser, and an Item no step opens shows none", () =>
    checkReadingProgress(page, ids, HALF));
  await test.step("opening an Item and closing it without a scroll keeps the progress another browser stored", () =>
    checkReopenWithoutScrolling(page, card, ids.opened));
  await test.step("closing the Sheet right after a scroll stores the progress, and closing it without a scroll after a refresh replaced its text stores none", async () => {
    await checkCloseRightAfterScrolling(page, card, ids.opened);
    await checkTextReplaced(page, card, ids.opened, MOTION_ITEM);
  });
  await test.step("the Paste card keeps its position, answers a retry and returns keyboard focus in the Sheet", () =>
    pasteOverSheet(page, card));
  await expandGridReader(page, card);
}

async function pasteOverSheet(page: Page, opener: Locator): Promise<void> {
  const url = "https://sheet-paste-smoke.invalid/page";
  const paste = page.locator(".paste-card");
  const sheet = page.locator("dialog.sheet:modal");
  const retry = paste.getByRole("button", { name: RETRY_LABEL });

  ownUrls(page.request, [url]);
  await pasteLink(page, url);
  await expect(retry).toBeVisible();
  const before = await paste.boundingBox();
  if (before === null) throw new Error("Missing failed Paste card");
  await opener.click();
  await expect(sheet).toBeVisible();
  await expect
    .poll(
      () =>
        paste.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          return el.contains(
            document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2),
          );
        }),
      { message: "the failed Paste is painted above the Sheet" },
    )
    .toBe(true);
  await expect(paste).toBeInViewport({ ratio: 1 });
  expect(await paste.boundingBox()).toEqual(before);
  await retry.focus();
  await expect(retry).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  await expect(paste).toBeVisible();

  await retryWhileOpen(page, opener, sheet, paste);
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  await pasteLink(page, MOTION_ITEM.url);
  await sheet.getByRole("button", { name: PASTE_OPEN, exact: true }).click();
  await expect(sheet.locator(".rd-title")).toBeFocused();
  await page.keyboard.press("Escape");
}

async function retryWhileOpen(page: Page, opener: Locator, sheet: Locator, paste: Locator) {
  await whileRestoreHolds(async () => {
    const rowRetry = page
      .locator("article.it")
      .filter({ hasText: "sheet-paste-smoke.invalid" })
      .getByRole("button", { name: /Try again/u });
    await page.route("**/api/items", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      await sheet.waitFor();
      await route.fulfill({ response });
    });
    try {
      await rowRetry.click();
      await opener.click();
      await expect(paste).toContainText(noticeDetail("restoring", "retry") ?? NOTICES.restoring);
      const alert = sheet
        .locator(':is([role="alert"], [aria-live="assertive"])')
        .filter({ hasText: NOTICES.restoring });
      await expect(alert).toHaveCount(1);
      await expect(alert).toBeVisible();
      expect(
        await alert.evaluate((node) => node.closest('[aria-hidden="true"], [inert]') === null),
      ).toBe(true);
      await paste.getByRole("button", { name: RETRY_LABEL }).press("Enter");
      await expect(paste.getByRole("button", { name: RETRY_LABEL })).toBeFocused();
      await paste.getByRole("button", { name: DISMISS_LABEL }).click();
      await expect(sheet.locator(".rd-back")).toBeFocused();
    } finally {
      await page.unroute("**/api/items");
    }
  });
}

async function checkGridMotion(
  page: Page,
  ids: Readonly<{ opened: number; unopened: number }>,
  card: Locator,
): Promise<void> {
  const id = ids.opened;
  const supported = await supportsMotion(page);
  const groups = ["item", "title"].map(
    (part) => `::view-transition-group(lib-${part}-${String(id)})`,
  );
  const shared = supported ? [groups] : [];
  await page.addInitScript(watchMotion);
  await page.goto("/");
  const opened = await motionOf(page, () => card.click(), 1);
  const escaped = await motionOf(page, () => page.keyboard.press("Escape"), 0);
  await motionOf(page, () => card.click(), 1);
  const backed = await motionOf(
    page,
    async () => {
      await page.goBack();
    },
    0,
  );

  for (const [action, runs] of [
    ["open", opened],
    ["Escape", escaped],
    ["Back", backed],
  ] as const) {
    expect(
      runs.map((run) => run.moved),
      action,
    ).toEqual(shared);
  }

  await page.emulateMedia({ reducedMotion: "reduce" });
  await checkReducedMotion(page, card, MOTION_ITEM.page.title, supported);
  await checkGridSheet(page, ids, card);
  await page.emulateMedia({ reducedMotion: "no-preference" });
}

export async function readerMotion(page: Page): Promise<void> {
  const id = await savedItem(page.request, MOTION_ITEM);
  const unopened = await savedItem(page.request, NEVER_OPENED);
  const card = page.locator(`.it[data-key="${String(id)}"] .it-open`);
  const stored = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);

  await page.evaluate(
    ([key, value]) => {
      localStorage.setItem(key, value);
    },
    [STORAGE_KEY, JSON.stringify({ layout: "grid" })] as const,
  );
  await checkGridMotion(page, { opened: id, unopened }, card);
  expect(await removedItem(page.request, unopened), "the removal of the Item no step opens").toBe(
    204,
  );

  await page.evaluate(
    ([key, value]) => {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    },
    [STORAGE_KEY, stored] as const,
  );
  await test.step("an Item whose stored text file is missing is not read to the end when it opens, and a short Item that holds text is", () =>
    checkMissingBodyNotRead(page));
}
