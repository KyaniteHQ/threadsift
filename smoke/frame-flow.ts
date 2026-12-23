import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { HIGHLIGHTS_PAGE } from "../web/src/highlights-page-text.ts";
import { INDEX_PAGE } from "../web/src/index-text.ts";
import { LOG_PAGE } from "../web/src/log-text.ts";
import { PROPOSALS_PAGE } from "../web/src/proposals-text.ts";
import { EMPTY_LIST } from "../web/src/text.ts";
import { TODAY_PAGE } from "../web/src/today-text.ts";
import { holdListRead, listReads } from "./held-reads.ts";
import {
  GRID,
  LIST,
  atViewport,
  openFromMasthead,
  openFromMenu,
  pickLayout,
} from "./screen-checks.ts";

type Target = readonly [selector: string, side: "left" | "right", measure?: "text"];

type Line = Readonly<{ wordmark: number; button: number }>;

const SIZES = [
  { width: 2560, height: 800 },
  { width: 1280, height: 800 },
] as const;

const WORDMARK: Target = [".masthead .wordmark", "left"];
const BUTTON: Target = [".masthead .mh-menu", "right"];
const LIBRARY: Target = [
  '[data-layout="list"] .lib-side > :first-child, [data-layout="grid"] .search',
  "left",
];
const PAGE_TITLE: Target = [".pg-title", "left"];
const PAGE_BODY: Target = [".pg-col > :first-child", "left"];
const EMPTY_HEADING: Target = [".empty h2", "left"];
const RAIL_TEXT: Target = [".st-rail-link", "left", "text"];

const edgesOf = (page: Page, targets: ReadonlyArray<Target>): Promise<Array<number>> =>
  page.evaluate(
    (list) =>
      list.map(([selector, side, measure]) => {
        const element = document.querySelector(selector);

        if (element === null) throw new Error(`no element matches ${selector}`);

        const range = document.createRange();

        range.selectNodeContents(element);

        const box = (measure === "text" ? range : element).getBoundingClientRect();

        return Math.round(box[side] * 10) / 10;
      }),
    targets,
  );

const EDGE_LEAST = 40;
const PAGES_WIDTH = 1320;

const gutterOf = (page: Page): Promise<number> =>
  page
    .locator(".frame")
    .evaluate((frame) => Number(getComputedStyle(frame, "::after").width.replace("px", "")));

const libOverhang = (page: Page): Promise<[number, number]> =>
  page.evaluate(() => {
    const box = document.querySelector(".lib")?.getBoundingClientRect();

    if (box === undefined) throw new Error("no element matches .lib");

    return [box.left, box.right - document.documentElement.clientWidth];
  });

async function expectEdges(
  page: Page,
  targets: ReadonlyArray<Target>,
  { wordmark, button }: Line,
  line: number,
): Promise<void> {
  await expect
    .poll(() => edgesOf(page, [WORDMARK, BUTTON, ...targets]))
    .toEqual([wordmark, button, ...targets.map(() => line)]);
}

async function expectPage(
  page: Page,
  open: () => Promise<void>,
  line: Line,
  body: ReadonlyArray<Target> = [PAGE_BODY],
): Promise<void> {
  await open();
  await expect(page.locator(".pg-title")).toBeVisible();
  await Promise.all(
    body.map(([selector]) => expect(page.locator(selector).first()).toBeAttached()),
  );
  await expectEdges(page, [PAGE_TITLE, ...body], line, line.wordmark);
}

const visit = (page: Page, path: string) => async (): Promise<void> => {
  await page.goto(path);
};

const fromMasthead = (page: Page, name: string) => (): Promise<void> =>
  openFromMasthead(page, name);

const fromMenu = (page: Page, name: string) => (): Promise<void> => openFromMenu(page, name);

async function expectListFillsWindow(page: Page, line: Line, content: number): Promise<void> {
  await expectEdges(page, [LIBRARY], line, content);
  await expect.poll(() => libOverhang(page)).toEqual([0, 0]);
}

async function inList(page: Page, line: Line, shown: Locator): Promise<number> {
  await page.goto("/");
  await pickLayout(page, LIST, "list");
  await expect(shown).toBeVisible();

  const [content = Number.NaN] = await edgesOf(page, [LIBRARY]);

  await expectListFillsWindow(page, line, content);

  return content;
}

async function inOpenItem(page: Page, line: Line): Promise<void> {
  const content = await inList(page, line, page.locator("article.it").first());

  await page.locator("article.it").first().getByRole("link").first().click();
  await expect(page).toHaveURL(/\/items\/\d+$/u);
  await expectListFillsWindow(page, line, content);
  await page.goto("/");
}

async function lineOf(page: Page, width: number): Promise<Line> {
  await page.goto("/");
  await pickLayout(page, GRID, "grid");
  await expect(page.locator(".lib")).toBeVisible();

  const shown = width - (await gutterOf(page));
  const wordmark = Math.max(EDGE_LEAST, (shown - PAGES_WIDTH) / 2);

  return { wordmark, button: shown - wordmark };
}

const listedPages = (page: Page): ReadonlyArray<() => Promise<void>> => [
  fromMasthead(page, INDEX_PAGE.masthead),
  fromMasthead(page, HIGHLIGHTS_PAGE.masthead),
  fromMenu(page, PROPOSALS_PAGE.masthead),
  fromMenu(page, LOG_PAGE.masthead),
];

async function expectPages(
  page: Page,
  [open, ...more]: ReadonlyArray<() => Promise<void>>,
  line: Line,
  body?: ReadonlyArray<Target>,
): Promise<void> {
  if (open === undefined) return;

  await expectPage(page, open, line, body);
  await expectPages(page, more, line, body);
}

async function everyScreen(page: Page, width: number): Promise<void> {
  const line = await lineOf(page, width);

  await expectEdges(page, [], line, line.wordmark);
  await expectPages(page, [...listedPages(page), fromMenu(page, TODAY_PAGE.masthead)], line);
  await expectPage(
    page,
    async () => {
      await openFromMasthead(page, INDEX_PAGE.masthead);
      await page.locator('a[href^="/topics/"]').first().click();
      await expect(page.locator(".pg-head[data-topic]")).toBeVisible();
    },
    line,
  );
  await expectPage(page, visit(page, "/import"), line);
  await expectPages(page, [visit(page, "/settings"), visit(page, "/settings/obsidian")], line, [
    PAGE_BODY,
    RAIL_TEXT,
  ]);
  await inOpenItem(page, line);
}

async function emptyScreens(page: Page, width: number): Promise<void> {
  const line = await lineOf(page, width);
  const heading = page.getByRole("heading", { name: EMPTY_LIST.heading, exact: true });

  await expect(heading).toBeVisible();
  await expectEdges(page, [EMPTY_HEADING], line, (await edgesOf(page, [LIBRARY]))[0] ?? Number.NaN);
  await expectPages(page, listedPages(page), line, [PAGE_BODY, EMPTY_HEADING]);
  await inList(page, line, heading);
}

async function atEverySize(
  page: Page,
  steps: (page: Page, width: number) => Promise<void>,
): Promise<void> {
  const [wide, narrow] = SIZES;

  await atViewport(page, wide, () => steps(page, wide.width));
  await atViewport(page, narrow, () => steps(page, narrow.width));
}

export async function emptyScreensStayPut(page: Page): Promise<void> {
  await page.route(listReads, holdListRead);
  await atEverySize(page, emptyScreens);
  await page.unroute(listReads, holdListRead);
}

export async function frameStaysPut(page: Page): Promise<void> {
  await atEverySize(page, everyScreen);
}
