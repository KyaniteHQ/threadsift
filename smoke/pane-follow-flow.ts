import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { drawn, openList, press, railHandle, stored } from "./pane-checks.ts";
import type { Drawn } from "./pane-checks.ts";

const WIDE = { width: 2560, height: 800 };

const RULE = {
  railFloor: 264,
  railSlope: 0.125,
  railCeiling: 320,
  listFloor: 420,
  listSlope: 0.22,
  listCeiling: 560,
  listSmallest: 300,
  readerSmallest: 480,
};

const clampTo = (low: number, value: number, high: number): number =>
  Math.min(Math.max(value, low), high);

const unmovedAt = (width: number, room: number, askedRail: number | null): Drawn => {
  const railDefault = clampTo(RULE.railFloor, width * RULE.railSlope, RULE.railCeiling);
  const listDefault = clampTo(RULE.listFloor, width * RULE.listSlope, RULE.listCeiling);
  const rail = Math.round(
    Math.min(askedRail ?? railDefault, room - RULE.listSmallest - RULE.readerSmallest),
  );
  const list = Math.round(
    Math.max(RULE.listSmallest, Math.min(listDefault, room - rail - RULE.readerSmallest)),
  );

  return { rail, list, reader: room - rail - list };
};

const ruleGap = async (page: Page, askedRail: number | null): Promise<Drawn> => {
  const width = page.viewportSize()?.width ?? 0;
  const room = await page.locator(".lib").evaluate((lib) => lib.clientWidth);
  const expected = unmovedAt(width, room, askedRail);
  const now = await drawn(page);

  return {
    rail: now.rail - expected.rail,
    list: now.list - expected.list,
    reader: now.reader - expected.reader,
  };
};

const NO_GAP = { rail: 0, list: 0, reader: 0 };

const RESIZES = [1080, 1100, 1284, 1680, 2240, 2560, 3840, 2240, 1284, 2560];

async function resizeTo(page: Page, width: number, askedRail: number | null): Promise<void> {
  await page.setViewportSize({ width, height: WIDE.height });
  await expect.poll(() => ruleGap(page, askedRail)).toEqual(NO_GAP);
}

const resizeAcross = (page: Page, askedRail: number | null): Promise<void> =>
  RESIZES.reduce(
    (done, width) => done.then(() => resizeTo(page, width, askedRail)),
    Promise.resolve(),
  );

export async function followWindow(page: Page): Promise<void> {
  await openList(page);
  await expect.poll(() => ruleGap(page, null)).toEqual(NO_GAP);
  await resizeAcross(page, null);
  expect(await stored(page)).toBeNull();
  await page.setViewportSize(WIDE);
  await press(railHandle(page), "End");

  const asked = (await drawn(page)).rail;

  await resizeAcross(page, asked);
  await page.setViewportSize(WIDE);
  await press(railHandle(page), "Enter");
  await expect.poll(() => ruleGap(page, null)).toEqual(NO_GAP);
  await resizeAcross(page, null);
  expect(await stored(page)).toBeNull();
}
