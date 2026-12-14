import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { PANE_WIDTHS_KEY } from "../web/src/pane-widths.ts";
import { RESIZE_LIST_LABEL, RESIZE_RAIL_LABEL } from "../web/src/text.ts";
import { LIST, pickLayout } from "./screen-checks.ts";

export type Facts = Readonly<{
  room: number;
  railMax: number;
  railDefault: number;
  listMin: number;
  listMax: number;
  listDefault: number;
  readerMin: number;
}>;

export type Drawn = Readonly<{ rail: number; list: number; reader: number }>;

export const railHandle = (page: Page) =>
  page.getByRole("separator", { name: RESIZE_RAIL_LABEL, exact: true });
export const listHandle = (page: Page) =>
  page.getByRole("separator", { name: RESIZE_LIST_LABEL, exact: true });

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

export const facts = async (page: Page): Promise<Facts> => {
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

export const drawn = async (page: Page): Promise<Drawn> => {
  const [rail, list, reader] = await Promise.all([
    widthOf(page, ".lib-side"),
    widthOf(page, ".list"),
    widthOf(page, ".reader-slot"),
  ]);

  return { rail, list, reader };
};

export const stored = (page: Page): Promise<string | null> =>
  page.evaluate((key) => localStorage.getItem(key), PANE_WIDTHS_KEY);

export const railLimit = (f: Facts): number =>
  Math.min(f.railMax, f.room - f.listMin - f.readerMin);

export const listLimit = (f: Facts, rail: number): number =>
  Math.max(f.listMin, Math.min(f.listMax, f.room - rail - f.readerMin));

export const gapFrom = async (page: Page, askedRail: number, askedList: number): Promise<Drawn> => {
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

export async function press(handle: Locator, key: string): Promise<void> {
  await handle.focus();
  await handle.press(key);
}

export async function openList(page: Page): Promise<void> {
  await page.goto("/");
  await pickLayout(page, LIST, "list");
  await expect(page.locator(".reader-slot")).toBeVisible();
  await expect(railHandle(page)).toBeVisible();
  await expect(listHandle(page)).toBeVisible();
}
