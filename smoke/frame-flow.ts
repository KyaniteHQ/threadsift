import { type Page, expect } from "@playwright/test";

import { HIGHLIGHTS_PAGE } from "../web/src/highlights-page-text.ts";
import { INDEX_PAGE } from "../web/src/index-text.ts";
import { LOG_PAGE } from "../web/src/log-text.ts";
import { PROPOSALS_PAGE } from "../web/src/proposals-text.ts";
import { GRID, LIST, atViewport, openFromMasthead, pickLayout } from "./screen-checks.ts";

type Target = readonly [selector: string, side: "left" | "right"];

type Line = Readonly<{ wordmark: number; button: number; content: number }>;

type Scene = Readonly<{ size: Readonly<{ width: number; height: number }>; framed: boolean }>;

const WIDER_THAN_THE_FRAME: Scene = { size: { width: 2560, height: 800 }, framed: true };
const NOT_WIDER: Scene = { size: { width: 1280, height: 800 }, framed: false };

const WORDMARK: Target = [".masthead .wordmark", "left"];
const BUTTON: Target = [".masthead .om-btn", "right"];
const LIBRARY: Target = [
  '[data-layout="list"] .lib-side > :first-child, [data-layout="grid"] .search',
  "left",
];
const PAGE_TITLE: Target = [".pg-title", "left"];
const PAGE_BODY: Target = [".pg-col > :first-child", "left"];

const edgesOf = (page: Page, targets: readonly Target[]): Promise<number[]> =>
  page.evaluate(
    (list) =>
      list.map(([selector, side]) => {
        const box = document.querySelector(selector)?.getBoundingClientRect();

        if (box === undefined) throw new Error(`no element matches ${selector}`);

        return Math.round(box[side] * 10) / 10;
      }),
    targets,
  );

const padOf = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const frame = document.querySelector(".frame");

    if (frame === null) throw new Error("no element matches .frame");

    const probe = document.createElement("div");

    probe.style.width = "var(--frame-pad)";
    frame.append(probe);

    const { width } = probe.getBoundingClientRect();

    probe.remove();

    return width;
  });

const libOverhang = (page: Page): Promise<[number, number]> =>
  page.evaluate(() => {
    const box = document.querySelector(".lib")?.getBoundingClientRect();

    if (box === undefined) throw new Error("no element matches .lib");

    return [box.left, box.right - document.documentElement.clientWidth];
  });

async function expectEdges(
  page: Page,
  targets: readonly Target[],
  { wordmark, button }: Line,
  line: number,
): Promise<void> {
  await expect
    .poll(() => edgesOf(page, [WORDMARK, BUTTON, ...targets]))
    .toEqual([wordmark, button, ...targets.map(() => line)]);
}

async function expectPage(page: Page, open: () => Promise<void>, line: Line): Promise<void> {
  await open();
  await expect(page.locator(".pg-title")).toBeVisible();
  await expectEdges(page, [PAGE_TITLE, PAGE_BODY], line, line.content);
}

const visit = (page: Page, path: string) => async (): Promise<void> => {
  await page.goto(path);
};

const fromMasthead = (page: Page, name: string) => (): Promise<void> =>
  openFromMasthead(page, name);

async function expectListFillsWindow(page: Page, line: Line): Promise<void> {
  await expectEdges(page, [LIBRARY], line, line.wordmark);
  await expect.poll(() => libOverhang(page)).toEqual([0, 0]);
}

async function inList(page: Page, line: Line): Promise<void> {
  await page.goto("/");
  await pickLayout(page, LIST, "list");
  await expect(page.locator(".lib")).toBeVisible();
  await expectListFillsWindow(page, line);
  await page.locator("article.it").first().getByRole("link").first().click();
  await expect(page).toHaveURL(/\/items\/\d+$/u);
  await expectListFillsWindow(page, line);
  await page.goto("/");
}

async function lineOfGrid(page: Page, { framed }: Scene): Promise<Line> {
  await page.goto("/");
  await pickLayout(page, GRID, "grid");
  await expect(page.locator(".lib")).toBeVisible();

  const [wordmark = Number.NaN, button = Number.NaN, content = Number.NaN] = await edgesOf(page, [
    WORDMARK,
    BUTTON,
    LIBRARY,
  ]);

  expect(wordmark).toBe(await padOf(page));

  if (framed) expect(content).toBeGreaterThan(wordmark);
  else expect(content).toBe(wordmark);

  return { wordmark, button, content };
}

async function everyScreen(page: Page, scene: Scene): Promise<void> {
  const line = await lineOfGrid(page, scene);

  await expectEdges(page, [LIBRARY], line, line.content);
  await expectPage(page, fromMasthead(page, INDEX_PAGE.masthead), line);
  await expectPage(
    page,
    async () => {
      await page.locator('a[href^="/topics/"]').first().click();
    },
    line,
  );
  await expectPage(page, fromMasthead(page, HIGHLIGHTS_PAGE.masthead), line);
  await expectPage(page, fromMasthead(page, PROPOSALS_PAGE.masthead), line);
  await expectPage(page, fromMasthead(page, LOG_PAGE.masthead), line);
  await expectPage(page, visit(page, "/import"), line);
  await expectPage(page, visit(page, "/settings"), line);
  await expectPage(page, visit(page, "/settings/obsidian"), line);
  await inList(page, line);
}

export async function frameStaysPut(page: Page): Promise<void> {
  await atViewport(page, WIDER_THAN_THE_FRAME.size, () => everyScreen(page, WIDER_THAN_THE_FRAME));
  await atViewport(page, NOT_WIDER.size, () => everyScreen(page, NOT_WIDER));
}
