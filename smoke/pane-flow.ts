import { type Locator, type Page, expect, test } from "@playwright/test";

import { PANE_WIDTHS_KEY } from "../web/src/pane-widths.ts";
import { RESIZE_LIST_LABEL, RESIZE_RAIL_LABEL, paneWidthText } from "../web/src/text.ts";
import { LIST, atViewport, pickLayout } from "./screen-checks.ts";

type Facts = Readonly<{
  room: number;
  railMax: number;
  railDefault: number;
  listMin: number;
  listMax: number;
  listDefault: number;
  readerMin: number;
}>;

type Drawn = Readonly<{ rail: number; list: number; reader: number }>;

const LAPTOP = { width: 1284, height: 800 };
const WIDE = { width: 2560, height: 800 };
const WINDOWS = [LAPTOP, { width: 1680, height: 800 }, WIDE, { width: 3840, height: 800 }];
const NARROW = { width: 1100, height: 800 };
const FIRST_THREE_PANES = { width: 1080, height: 800 };
const LAST_STACKED = { width: 1079, height: 800 };
const DRAG_PX = 40;

const railHandle = (page: Page) => page.getByRole("separator", { name: RESIZE_RAIL_LABEL });
const listHandle = (page: Page) => page.getByRole("separator", { name: RESIZE_LIST_LABEL });

const tokenPixels = (page: Page, token: string): Promise<number> =>
  page.evaluate((name) => {
    const probe = document.createElement("div");

    probe.style.position = "absolute";
    probe.style.width = `var(${name})`;
    document.documentElement.append(probe);

    const width = probe.getBoundingClientRect().width;

    probe.remove();

    return width;
  }, token);

const widthOf = (page: Page, selector: string): Promise<number> =>
  page.locator(selector).evaluate((pane) => pane.getBoundingClientRect().width);

const facts = async (page: Page): Promise<Facts> => {
  const [room, railMax, railDefault, listMin, listMax, listDefault, readerMin] = await Promise.all([
    page.locator(".lib").evaluate((lib) => lib.clientWidth),
    tokenPixels(page, "--rail-max"),
    tokenPixels(page, "--rail-w"),
    tokenPixels(page, "--list-min"),
    tokenPixels(page, "--list-max"),
    tokenPixels(page, "--list-w"),
    tokenPixels(page, "--reader-min"),
  ]);

  return { room, railMax, railDefault, listMin, listMax, listDefault, readerMin };
};

const drawn = async (page: Page): Promise<Drawn> => {
  const [rail, list, reader] = await Promise.all([
    widthOf(page, ".lib-side"),
    widthOf(page, ".list"),
    widthOf(page, ".reader-slot"),
  ]);

  return { rail, list, reader };
};

const stored = (page: Page): Promise<string | null> =>
  page.evaluate((key) => localStorage.getItem(key), PANE_WIDTHS_KEY);

const railLimit = (f: Facts): number => Math.min(f.railMax, f.room - f.listMin - f.readerMin);

const listLimit = (f: Facts, rail: number): number =>
  Math.max(f.listMin, Math.min(f.listMax, f.room - rail - f.readerMin));

const gapFrom = async (page: Page, askedRail: number, askedList: number): Promise<Drawn> => {
  const f = await facts(page);
  const now = await drawn(page);
  const rail = Math.min(askedRail, railLimit(f));
  const list = Math.max(f.listMin, Math.min(askedList, f.room - rail - f.readerMin));

  return {
    rail: now.rail - rail,
    list: now.list - list,
    reader: now.reader - (f.room - rail - list),
  };
};

async function press(handle: Locator, key: string): Promise<void> {
  await handle.focus();
  await handle.press(key);
}

async function openList(page: Page): Promise<void> {
  await page.goto("/");
  await pickLayout(page, LIST, "list");
  await expect(page.locator(".reader-slot")).toBeVisible();
  await expect(railHandle(page)).toBeVisible();
  await expect(listHandle(page)).toBeVisible();
}

const readStateWrapsAt = (page: Page, width: number): Promise<boolean> =>
  page.locator(".app").evaluate((app, wanted) => {
    const before = app.style.getPropertyValue("--rail-w");

    app.style.setProperty("--rail-w", `${String(wanted)}px`);

    const rows = new Set(
      [...document.querySelectorAll(".fl-seg-b")].map((b) =>
        Math.round(b.getBoundingClientRect().top),
      ),
    ).size;

    app.style.setProperty("--rail-w", before);

    return rows > 1;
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

  expect(await readStateWrapsAt(page, smallest)).toBe(false);
  expect(await readStateWrapsAt(page, smallest - 1)).toBe(true);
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

const defaultGap = async (page: Page): Promise<Drawn> => {
  const f = await facts(page);
  const now = await drawn(page);

  return { rail: now.rail - f.railDefault, list: now.list - f.listDefault, reader: 0 };
};

const NO_GAP = { rail: 0, list: 0, reader: 0 };

async function followWindow(page: Page): Promise<void> {
  await openList(page);
  await expect.poll(() => defaultGap(page)).toEqual(NO_GAP);

  const wide = await facts(page);

  await atViewport(page, LAPTOP, async () => {
    await expect.poll(() => defaultGap(page)).toEqual(NO_GAP);

    const laptop = await facts(page);

    expect(laptop.railDefault).toBeLessThan(wide.railDefault);
    expect(laptop.listDefault).toBeLessThan(wide.listDefault);
  });
  await expect.poll(() => defaultGap(page)).toEqual(NO_GAP);
  await press(railHandle(page), "End");

  const asked = (await drawn(page)).rail;

  await atViewport(page, LAPTOP, async () => {
    const laptop = await facts(page);

    await expect
      .poll(() => gapFrom(page, asked, laptop.listDefault))
      .toEqual({ rail: 0, list: 0, reader: 0 });
  });
  await expect.poll(() => gapFrom(page, asked, wide.listDefault)).toEqual(NO_GAP);
  await press(railHandle(page), "Enter");
  await expect.poll(() => defaultGap(page)).toEqual(NO_GAP);
  expect(await stored(page)).toBeNull();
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
  await test.step("in List the two handles are named separators whose value is the pane's width; Home, End and Enter move the filters pane to the smallest width that keeps the Read state control on one line, to the largest the window allows and to its default, and the item list to its largest, smallest and default width, as the page's layout and tokens compute them", () =>
    handlesReachTheirLimits(page));
  await test.step("a click on a handle saves no width, Escape during a drag puts the pane back, a drag moves the pane by the pointer's distance and is saved by itself, the width survives a reload and a double press resets it", () =>
    dragSavesOnlyAMove(page));
  await test.step("with both panes at their largest width the Reader keeps 480px, and a window narrowed to 1100px takes the room from the item list first, then from the filters pane, keeps the handles and returns the saved widths when the window widens", () =>
    readerKeepsItsMinimum(page));
  await test.step("a pane the owner never moved follows the window (264px and 420px at 1284px, 320px and 560px at 2560px, both ways of a resize), a filters pane the owner moved keeps its width through the resize while the item list gives way, and a reset returns to the window's default", () =>
    atViewport(page, WIDE, () => followWindow(page)));
  await test.step("the handles are there from 1080px wide and gone at 1079px, where the panes stack", () =>
    handlesStartAt1080(page));
}
