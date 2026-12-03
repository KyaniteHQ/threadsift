import { type Locator, type Page, expect, test } from "@playwright/test";
import { z } from "zod";

import { EXPAND_READER } from "../web/src/reader-text.ts";
import { ADD_LABEL, CLOSE_LABEL, DISMISS_LABEL, PASTE_LABEL } from "../web/src/text.ts";
import { LONG_PAGE } from "./reader-side-items.ts";

const MotionsSchema = z.array(
  z.object({ done: z.boolean(), moved: z.array(z.string()), changing: z.number() }),
);

export const MOTION_ITEM = {
  url: "https://example.com/guides/reader-motion",
  page: { markdown: LONG_PAGE.page.markdown, title: "Opening from a card" },
  digest: {
    title: "Opening from a card",
    topic: "Reading",
    tags: ["motion"],
    summary: "The card grows into the Reader.\nClosing runs it back.",
    keyPoints: ["One shared name per Item"],
  },
};

export function watchMotion(): void {
  const start = document.startViewTransition.bind(document);
  const runs: { done: boolean; moved: readonly string[]; changing: number }[] = [];
  const write = (): void => {
    document.documentElement.dataset["motion"] = JSON.stringify(runs);
  };

  document.startViewTransition = (update) => {
    const transition = start(update);
    const moved: readonly string[] = [];
    const run = { done: false, moved, changing: 0 };
    runs.push(run);
    write();

    const end = (): void => {
      run.done = true;
      write();
    };
    const measure = (): void => {
      const changing = document.documentElement
        .getAnimations({ subtree: true })
        .map((each) => each.effect)
        .filter((each) => each instanceof KeyframeEffect)
        .filter((each) => (each.pseudoElement ?? "").startsWith("::view-transition"))
        .filter((each) => {
          const frames = each.getKeyframes();

          return ["opacity", "transform", "width", "height"].some(
            (key) => String(frames.at(0)?.[key]) !== String(frames.at(-1)?.[key]),
          );
        });

      run.changing = changing.length;
      run.moved = changing
        .map((each) => /^::view-transition-group\((.+)\)$/u.exec(each.pseudoElement ?? "")?.[1])
        .filter((name): name is string => name !== undefined && name !== "root");
      write();
    };

    transition.ready.then(measure, write);
    transition.finished.then(end, end);

    return transition;
  };
}

const motions = async (page: Page) =>
  MotionsSchema.parse(
    JSON.parse(await page.evaluate(() => document.documentElement.dataset["motion"] ?? "[]")),
  );

export async function motionOf(page: Page, act: () => Promise<void>, readers: number) {
  const since = (await motions(page)).length;

  await act();
  await expect(page.locator(".reader-slot")).toHaveCount(readers);
  await expect
    .poll(
      async () => {
        const runs = (await motions(page)).slice(since);

        return runs.length > 0 && runs.every((run) => run.done);
      },
      { message: "a view transition starts and finishes" },
    )
    .toBe(true);

  return (await motions(page)).slice(since);
}

async function expandGridReader(page: Page, card: Locator): Promise<void> {
  const viewport = page.viewportSize();
  if (viewport === null) throw new Error("Grid smoke requires a viewport");
  const root = page.locator(".app");
  const expand = page.getByRole("button", { name: EXPAND_READER });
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
  const readingPosition = 900;
  const slot = page.locator("dialog.sheet .reader-slot");
  const close = slot.getByRole("button", { name: CLOSE_LABEL, exact: true });

  await slot.locator(".rd-orig .md").waitFor();
  await slot.hover();
  await page.mouse.wheel(0, readingPosition);
  await expect(slot).toHaveJSProperty("scrollTop", readingPosition);
  await expect.poll(() => savedPlace(page, itemId)).not.toBeNull();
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

export async function checkGridSheet(page: Page, id: number, card: Locator): Promise<void> {
  await test.step("focusing Close keeps the Sheet scrolled and closing it preserves the saved reading place", () =>
    closeScrolledSheet(page, id));
  await test.step("a refused Paste stays visible and can be dismissed while the Sheet is open", async () => {
    await page.getByRole("textbox", { name: PASTE_LABEL }).fill("not a link");
    await page.getByRole("button", { name: ADD_LABEL, exact: true }).click();
    const paste = page.locator(".paste-card");
    await expect(paste).toBeVisible();
    await card.click();
    const sheet = page.locator("dialog.sheet:modal");
    await expect(sheet.locator(".paste-card")).toBeInViewport({ ratio: 1 });
    await sheet.getByRole("button", { name: DISMISS_LABEL }).click();
    await expect(paste).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(card).toBeFocused();
  });
  await expandGridReader(page, card);
}
