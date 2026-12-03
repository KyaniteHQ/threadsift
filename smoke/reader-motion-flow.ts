import { type Page, expect } from "@playwright/test";
import { z } from "zod";

import { CLOSE_LABEL } from "../web/src/text.ts";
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

export async function closeScrolledSheet(page: Page, itemId: number): Promise<void> {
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
