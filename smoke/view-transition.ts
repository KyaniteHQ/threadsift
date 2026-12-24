import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { z } from "zod";

import { NEXT_ITEM, PREVIOUS_ITEM } from "../web/src/reader-text.ts";

const MotionsSchema = z.array(
  z.object({
    done: z.boolean(),
    moved: z.array(z.string()),
    faded: z.array(z.object({ snapshot: z.string(), from: z.number(), to: z.number() })),
  }),
);

export function watchMotion(): void {
  if (!("startViewTransition" in document)) return;
  const start = document.startViewTransition.bind(document);
  const runs: z.infer<typeof MotionsSchema> = [];
  const write = (): void => {
    document.documentElement.dataset["motion"] = JSON.stringify(runs);
  };

  document.startViewTransition = (update) => {
    const transition = start(update);
    const run: (typeof runs)[number] = { done: false, moved: [], faded: [] };
    runs.push(run);
    write();

    const end = (): void => {
      run.done = true;
      write();
    };
    const measure = (): void => {
      const effects = document.documentElement
        .getAnimations({ subtree: true })
        .map((each) => each.effect)
        .filter((each) => each instanceof KeyframeEffect)
        .filter((each) => (each.pseudoElement ?? "").startsWith("::view-transition"));
      for (const effect of effects) {
        const frames = effect.getKeyframes();
        const snapshot = effect.pseudoElement ?? "";
        const first = frames[0];
        const last = frames.at(-1);

        if (first?.["opacity"] !== last?.["opacity"]) {
          run.faded.push({
            snapshot,
            from: Number(first?.["opacity"]),
            to: Number(last?.["opacity"]),
          });
        }
        if (
          ["transform", "width", "height"].some((key) =>
            frames.some((f) => f[key] !== first?.[key]),
          )
        ) {
          run.moved.push(snapshot);
        }
      }
      run.moved.sort();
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

export const supportsMotion = (page: Page) =>
  page.evaluate(() => "startViewTransition" in document);

export async function motionOf(page: Page, act: () => Promise<void>, readers: number) {
  const supported = await supportsMotion(page);
  const since = (await motions(page)).length;

  await act();
  await expect(page.locator(".reader-slot")).toHaveCount(readers);
  if (!supported) return [];
  await expect
    .poll(
      async () => {
        const runs = (await motions(page)).slice(since);

        return runs.every((run) => run.done);
      },
      { message: "every recorded view transition finishes" },
    )
    .toBe(true);

  return (await motions(page)).slice(since);
}

export async function checkReducedMotion(
  page: Page,
  card: Locator,
  itemTitle: string,
  supported: boolean,
): Promise<void> {
  const reduced = await motionOf(page, () => card.click(), 1);

  expect(
    reduced.map((run) => run.moved),
    "reduced motion keeps both snapshots still",
  ).toEqual(supported ? [[]] : []);
  if (supported) {
    expect(reduced[0]?.faded, "the opening snapshots cross-fade in opposite directions").toEqual([
      { snapshot: "::view-transition-new(reader-fade)", from: 0, to: 1 },
      { snapshot: "::view-transition-old(reader-fade)", from: 1, to: 0 },
    ]);
  }

  const title = page.locator(".rd-title:visible");
  const step = await motionOf(
    page,
    async () => {
      await page.getByRole("button", { name: NEXT_ITEM, exact: true }).click();
      await expect(title).not.toHaveText(itemTitle);
    },
    1,
  );
  expect(
    step.every((run) => run.moved.length === 0 && run.faded.length === 0),
    "a reduced-motion step stays still",
  ).toBe(true);
  await page.getByRole("button", { name: PREVIOUS_ITEM, exact: true }).click();
  await expect(title).toHaveText(itemTitle);
}
