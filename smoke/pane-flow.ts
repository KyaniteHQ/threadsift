import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { paneWidthText } from "../web/src/text.ts";
import {
  drawn,
  facts,
  gapFrom,
  listHandle,
  listLimit,
  openList,
  press,
  railHandle,
  railLimit,
  stored,
} from "./pane-checks.ts";
import { followWindow } from "./pane-follow-flow.ts";
import { atViewport } from "./screen-checks.ts";

const LAPTOP = { width: 1284, height: 800 };
const WIDE = { width: 2560, height: 800 };
const WINDOWS = [LAPTOP, { width: 1680, height: 800 }, WIDE, { width: 3840, height: 800 }];
const NARROW = { width: 1100, height: 800 };
const FIRST_THREE_PANES = { width: 1080, height: 800 };
const LAST_STACKED = { width: 1079, height: 800 };
const DRAG_PX = 40;

const sourceRowWrapsAt = (page: Page, width: number): Promise<boolean> =>
  page.locator(".app").evaluate((app, wanted) => {
    const before = app.style.getPropertyValue("--rail-w");

    app.style.setProperty("--rail-w", `${String(wanted)}px`);

    const wraps = [...document.querySelectorAll(".lib-side .fl-src .fl-row")].some(
      (row) =>
        row.getBoundingClientRect().height >
        Number(getComputedStyle(row).minHeight.replace("px", "")) + 1,
    );

    app.style.setProperty("--rail-w", before);

    return wraps;
  }, width);

const atEveryWindow = (page: Page, run: (page: Page) => Promise<void>): Promise<void> =>
  WINDOWS.reduce(
    (done, size) => done.then(() => atViewport(page, size, () => run(page))),
    Promise.resolve(),
  );

const handlesReachTheirLimits = (page: Page): Promise<void> => atEveryWindow(page, reachLimits);

async function reachLimits(page: Page): Promise<void> {
  await openList(page);

  const f = await facts(page);

  await expect(railHandle(page)).toHaveAttribute("aria-valuetext", paneWidthText(f.railDefault));
  await press(railHandle(page), "Home");

  const smallest = (await drawn(page)).rail;

  expect(await sourceRowWrapsAt(page, smallest)).toBe(false);
  expect(await sourceRowWrapsAt(page, smallest - 1)).toBe(true);
  await expect(railHandle(page)).toHaveAttribute("aria-valuetext", paneWidthText(smallest));
  await press(railHandle(page), "End");
  expect((await drawn(page)).rail).toBe(railLimit(f));
  await press(railHandle(page), "Enter");
  expect((await drawn(page)).rail).toBe(f.railDefault);
  expect(await stored(page)).toBeNull();
  await press(listHandle(page), "End");
  expect((await drawn(page)).list).toBe(listLimit(f, f.railDefault));
  await press(listHandle(page), "Home");
  expect((await drawn(page)).list).toBe(f.listMin);
  await press(listHandle(page), "Enter");
  expect((await drawn(page)).list).toBe(f.listDefault);
  expect(await stored(page)).toBeNull();
}

const dragSavesOnlyAMove = (page: Page): Promise<void> =>
  atViewport(page, LAPTOP, () => dragAndSave(page));

async function dragAndSave(page: Page): Promise<void> {
  await openList(page);

  const f = await facts(page);
  const box = await railHandle(page).boundingBox();

  if (box === null) throw new Error("the rail handle has no box");

  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.up();
  expect(await stored(page)).toBeNull();
  await page.mouse.down();
  await page.mouse.move(x + DRAG_PX, y, { steps: 4 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect((await drawn(page)).rail).toBe(f.railDefault);
  expect(await stored(page)).toBeNull();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + DRAG_PX, y, { steps: 4 });
  await page.mouse.up();
  expect((await drawn(page)).rail).toBe(f.railDefault + DRAG_PX);
  expect(JSON.parse((await stored(page)) ?? "{}")).toEqual({ rail: f.railDefault + DRAG_PX });
  await page.reload();
  await expect(railHandle(page)).toBeVisible();
  expect((await drawn(page)).rail).toBe(f.railDefault + DRAG_PX);
  await railHandle(page).dblclick();
  expect((await drawn(page)).rail).toBe(f.railDefault);
  expect(await stored(page)).toBeNull();
}

const readerKeepsItsMinimum = (page: Page): Promise<void> =>
  atViewport(page, LAPTOP, () => keepReader(page));

async function keepReader(page: Page): Promise<void> {
  await openList(page);
  await press(railHandle(page), "End");
  await press(listHandle(page), "End");

  const f = await facts(page);
  const now = await drawn(page);
  const rail = railLimit(f);

  expect(now.rail).toBe(rail);
  expect(now.list).toBe(listLimit(f, rail));
  expect(now.reader).toBe(f.room - now.rail - now.list);
  expect(now.reader).toBeGreaterThanOrEqual(f.readerMin);
  await atViewport(page, NARROW, async () => {
    await expect(railHandle(page)).toBeVisible();
    await expect(listHandle(page)).toBeVisible();
    await expect.poll(() => gapFrom(page, rail, now.list)).toEqual({ rail: 0, list: 0, reader: 0 });
    expect((await drawn(page)).reader).toBeGreaterThanOrEqual(f.readerMin);
  });
  await expect.poll(() => gapFrom(page, rail, now.list)).toEqual({ rail: 0, list: 0, reader: 0 });
  await atViewport(page, NARROW, async () => {
    const narrow = await facts(page);

    await press(railHandle(page), "End");
    expect((await drawn(page)).rail).toBe(railLimit(narrow));
    await press(railHandle(page), "Enter");
    await press(listHandle(page), "Enter");
    expect((await drawn(page)).rail).toBe(narrow.railDefault);
  });
  await expect(railHandle(page)).toBeVisible();
}

async function handlesStartAt1080(page: Page): Promise<void> {
  await openList(page);
  await atViewport(page, FIRST_THREE_PANES, async () => {
    await expect(railHandle(page)).toBeVisible();
    await expect(listHandle(page)).toBeVisible();
    await press(railHandle(page), "End");
    expect((await drawn(page)).rail).toBe(railLimit(await facts(page)));
    await press(railHandle(page), "Enter");
  });
  await atViewport(page, LAST_STACKED, async () => {
    await expect(railHandle(page)).toHaveCount(0);
    await expect(listHandle(page)).toHaveCount(0);
    expect(
      await page.locator(".app").evaluate((app) => app.style.getPropertyValue("--rail-w")),
    ).toBe("");
  });
}

export async function paneSteps(page: Page): Promise<void> {
  await test.step("at 1284, 1680, 2560 and 3840px wide, in List the two handles are named separators whose value is the pane's width; Home, End and Enter move the filters pane to the smallest width that keeps the Read state control on one line, to the largest the window allows and to its default, and the item list to its largest, smallest and default width, as the page's layout and tokens compute them", () =>
    handlesReachTheirLimits(page));
  await test.step("at 1284, 1680, 2560 and 3840px wide, a click on a handle saves no width, Escape during a drag puts the pane back, a drag moves the pane by the pointer's distance and is saved by itself, the width survives a reload and a double press resets it", () =>
    dragSavesOnlyAMove(page));
  await test.step("with both panes at their largest width the Reader keeps 480px, and a window narrowed to 1100px takes the room from the item list first, then from the filters pane, keeps the handles and returns the saved widths when the window widens", () =>
    readerKeepsItsMinimum(page));
  await test.step("a pane the owner never moved follows the window by the rule (the filters pane 12.5% of the width between 264px and 320px, the item list 22% between 420px and 560px, each cut to what the Reader's 480px leaves) through a resize across 1080, 1100, 1284, 1680, 2240, 2560 and 3840px and back, a filters pane the owner moved keeps its width through the same resizes, and Enter puts it back on the rule", () =>
    atViewport(page, WIDE, () => followWindow(page)));
  await test.step("the handles are there from 1080px wide and gone at 1079px, where the panes stack", () =>
    handlesStartAt1080(page));
}
