import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { z } from "zod";

import { STORAGE_KEY } from "../design/system/settings.ts";
import { LONG_PAGE } from "./reader-side-items.ts";
import {
  NEVER_OPENED,
  checkCloseRightAfterScrolling,
  checkReadingProgress,
  checkMissingBodyNotRead,
  checkReopenWithoutScrolling,
  checkTextReplaced,
  closeReader,
  readerSlot,
  storedProgress,
} from "./reading-progress-flow.ts";
import { removedItem, savedItem } from "./saved-item.ts";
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

async function closeScrolledReader(page: Page, itemId: number): Promise<void> {
  const slot = readerSlot(page);
  const close = slot.locator(".rd-back");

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
    "focus on the back control keeps the reading place",
  ).toBe(readingPosition);
  await expect(close).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Enter");
  await expect(slot).toHaveCount(0);
  expect(await savedPlace(page, itemId)).toEqual(whileReading);
}

async function checkOpenReader(
  page: Page,
  ids: Readonly<{ opened: number; unopened: number }>,
  card: Locator,
): Promise<void> {
  await test.step("focus on the back control keeps the Reader scrolled, and closing it preserves the saved reading place", () =>
    closeScrolledReader(page, ids.opened));
  await test.step("an Item read to half shows a line at half on its card after a reload and in a second browser, and an Item no step opens shows none", () =>
    checkReadingProgress(page, ids, HALF));
  await test.step("opening an Item and closing it without a scroll keeps the progress another browser stored", () =>
    checkReopenWithoutScrolling(page, card, ids.opened));
  await test.step("closing the Reader right after a scroll stores the progress, and closing it without a scroll after a refresh replaced its text stores none", async () => {
    await checkCloseRightAfterScrolling(page, card, ids.opened);
    await checkTextReplaced(page, card, ids.opened, MOTION_ITEM);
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
  const closed = await motionOf(page, () => closeReader(page), 0);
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
    ["the back control", closed],
    ["Back", backed],
  ] as const) {
    expect(
      runs.map((run) => run.moved),
      action,
    ).toEqual(shared);
  }

  await page.emulateMedia({ reducedMotion: "reduce" });
  await checkReducedMotion(page, card, MOTION_ITEM.page.title, supported);
  await checkOpenReader(page, ids, card);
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
