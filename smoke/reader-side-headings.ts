import { chromium, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { SECTION_TITLES, SUMMARY_LABEL } from "../src/core/contract/reader-text.ts";
import { newerNoteReadAgain } from "./note-editors-flow.ts";
import {
  BARE_COMMENT,
  CURRENT,
  HEADED_ENTRIES,
  PARTS,
  SIDE_VIEWPORT,
  afterTwoFrames,
  contents,
  headingEntry,
  heightOf,
  holdDetail,
  noteField,
  openFromList,
  reader,
} from "./reader-side-items.ts";
import { atViewport } from "./screen-checks.ts";

const HIDE_SCROLLBARS = "--hide-scrollbars";

const ROWS = 4;

const SHORT = 360;

const DEPTHS = [
  ["Install", "1"],
  ["Linux", "2"],
  ["Verify", "2"],
] as const;

type OpenedItem = Readonly<{ from: number; id: number; title: string }>;

export async function titleKeepsItsPlace(page: Page, opened: OpenedItem): Promise<void> {
  const browser = await chromium.launch({ ignoreDefaultArgs: [HIDE_SCROLLBARS] });

  try {
    const context = await browser.newContext({
      baseURL: new URL(page.url()).origin,
      storageState: await page.context().storageState(),
      viewport: SIDE_VIEWPORT,
    });

    await titleKeepsItsPlaceWith(await context.newPage(), opened);
  } finally {
    await browser.close();
  }
}

const scrollerOf = (page: Page) =>
  page.locator(".reader-slot").evaluate((slot) => ({
    room: Math.round(slot.getBoundingClientRect().width - slot.clientWidth),
    overflows: slot.scrollHeight > slot.clientHeight,
  }));

async function titleKeepsItsPlaceWith(page: Page, { from, id, title }: OpenedItem): Promise<void> {
  const held = holdDetail(page, id);

  await page.goto(`/items/${String(from)}`);
  await expect(reader(page).locator(".rd-nt")).toBeVisible();
  await held.hold();

  try {
    const places = await page.evaluateHandle((text: string) => {
      const seen: Array<number> = [];
      const watch = (): void => {
        const heading = [...document.querySelectorAll(".rd-title")].find(
          (each) => each.textContent === text,
        );

        if (heading !== undefined) seen.push(Math.round(heading.getBoundingClientRect().x));

        requestAnimationFrame(watch);
      };

      watch();

      return seen;
    }, title);

    await openFromList(page, title);
    await expect.poll(async () => (await places.jsonValue()).length).toBeGreaterThan(0);
    expect(
      (await scrollerOf(page)).room,
      "a scrollbar's room while the detail loads",
    ).toBeGreaterThan(0);
    held.release();
    await expect(reader(page).locator(".rd-nt")).toBeVisible();

    const loaded = await scrollerOf(page);

    expect(loaded.overflows, "the Reader scrolls once the text arrives").toBe(true);
    expect(loaded.room, "a scrollbar's room once the text arrives").toBeGreaterThan(0);
    await afterTwoFrames(page);
    expect(new Set(await places.jsonValue()).size, "the title's x in every frame").toBe(1);
  } finally {
    await held.drop();
  }
}

export async function headingsListed(page: Page, id: number): Promise<number> {
  await page.goto(`/items/${String(id)}`);

  const note = noteField(page);
  const linux = reader(page).getByRole("heading", { name: "Linux", exact: true });

  await expect(contents(page).getByRole("button")).toHaveText([
    SUMMARY_LABEL,
    SECTION_TITLES.article,
    ...HEADED_ENTRIES,
  ]);
  await expect(contents(page)).not.toContainText("<img");
  await expect(reader(page).getByRole("heading", { name: /^<img src=/u })).toHaveCount(2);
  await expect(contents(page).getByRole("button", { name: "Array<T>", exact: true })).toHaveCount(
    1,
  );
  await expect(reader(page).getByRole("heading", { name: "Array<T>", exact: true })).toHaveCount(1);
  await Promise.all(
    DEPTHS.map(([name, depth]) =>
      expect(
        contents(page)
          .locator("li")
          .filter({ has: page.getByRole("button", { name, exact: true }) }),
      ).toHaveAttribute("data-depth", depth),
    ),
  );

  const address = page.url();

  await headingEntry(page, "Linux").click();
  await expect(linux).toBeFocused();
  await expect(linux).toBeInViewport();
  await expect(headingEntry(page, "Linux")).toHaveAttribute(...CURRENT);
  await expect(headingEntry(page, "Install")).not.toHaveAttribute("aria-current");
  await expect(page).toHaveURL(address);
  await expect(headingEntry(page, "Back up")).not.toHaveAttribute("aria-current");

  const ink = (name: string) =>
    headingEntry(page, name).evaluate((element) => getComputedStyle(element).color);
  const atRest = await ink("Back up");

  await headingEntry(page, "Back up").hover();
  expect(await ink("Back up"), "a hovered entry that is not marked stays muted").toBe(atRest);
  await page.mouse.move(0, 0);

  const quiet = await heightOf(note);

  await note.focus();

  const open = await heightOf(note);

  expect(quiet, "an empty Note is one line").toBeLessThan(open);
  await page.keyboard.press("Escape");
  expect(await heightOf(note)).toBe(quiet);
  await note.fill("A draft that is not saved.");
  await page.keyboard.press("Escape");
  expect(await heightOf(note)).toBeGreaterThanOrEqual(open);
  await note.fill("");
  await page.keyboard.press("Escape");

  return open;
}

export async function headingsWithinBudget(page: Page, id: number): Promise<void> {
  await page.goto(`/items/${String(id)}`);

  await expect(contents(page).getByRole("button")).toHaveText([
    SUMMARY_LABEL,
    SECTION_TITLES.article,
    ...PARTS,
  ]);
  await atViewport(page, { ...SIDE_VIEWPORT, height: 600 }, async () => {
    const list = contents(page).getByRole("list");
    const last = headingEntry(page, PARTS.at(-1) ?? "");

    await expect
      .poll(() =>
        list.evaluate((element) => {
          element.scrollTop = element.scrollHeight;

          return element.scrollTop;
        }),
      )
      .toBeGreaterThan(0);
    await list.evaluate((element) => {
      element.scrollTop = 0;
    });
    await expect(noteField(page)).toBeInViewport();
    await expect(reader(page).locator(".rd-hl .rd-h")).toBeInViewport();
    await reader(page).evaluate((element) => {
      element.closest(".reader-slot")?.scrollTo(0, element.scrollHeight);
    });
    await expect(last).toHaveAttribute(...CURRENT);
    await expect(last).toBeInViewport();
  });

  await atViewport(page, { ...SIDE_VIEWPORT, height: SHORT }, async () => {
    const list = contents(page).getByRole("list");
    const row = (await contents(page).getByRole("button").first().boundingBox())?.height ?? 0;

    expect(
      await list.evaluate((element) => element.clientHeight),
      "rows of the list where the side column has no room to give",
    ).toBeGreaterThanOrEqual(ROWS * row);
  });
}

export async function oneSectionHasNoContents(page: Page, id: number): Promise<void> {
  await page.goto(`/items/${String(id)}`);
  await expect(reader(page).locator(".rd-comments")).toContainText(BARE_COMMENT);
  await expect(contents(page)).toHaveCount(0);
  await expect(reader(page).locator(".rd-bar .rd-cm")).toBeVisible();
}

export async function draftKeptPerEditor(page: Page, id: number): Promise<void> {
  const address = `/items/${String(id)}`;
  const unsaved = "Text the first Reader has not saved.";

  await page.goto(address);

  const opened = page.context().waitForEvent("page");

  await page.evaluate((path) => {
    window.open(path);
  }, address);

  const other = await opened;

  try {
    await other.setViewportSize(SIDE_VIEWPORT);

    const saved = await noteField(other).inputValue();

    await noteField(page).fill(unsaved);
    await afterTwoFrames(page);
    await noteField(other).fill(`${saved} and more`);
    await afterTwoFrames(other);
    await noteField(other).fill(saved);
    await afterTwoFrames(other);
    await page.reload();
    await expect(noteField(page)).toHaveValue(unsaved);
    await noteField(page).fill(saved);
    await afterTwoFrames(page);
  } finally {
    await other.close();
  }
  await newerNoteReadAgain(page, id);
}
