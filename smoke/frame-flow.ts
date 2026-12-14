import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { HIGHLIGHTS_PAGE } from "../web/src/highlights-page-text.ts";
import { INDEX_PAGE } from "../web/src/index-text.ts";
import { LOG_PAGE } from "../web/src/log-text.ts";
import { PROPOSALS_PAGE } from "../web/src/proposals-text.ts";
import { EMPTY_LIST } from "../web/src/text.ts";
import { TODAY_PAGE } from "../web/src/today-text.ts";
import { holdListRead, listReads } from "./held-reads.ts";
import { GRID, LIST, atViewport, openFromMasthead, pickLayout } from "./screen-checks.ts";

type Target = readonly [selector: string, side: "left" | "right", measure?: "text"];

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

type Rule = Readonly<{ pad: number; gutter: number; width: number }>;

const ruleOf = (page: Page): Promise<Rule> =>
  page.evaluate(() => {
    const frame = document.querySelector(".frame");

    if (frame === null) throw new Error("no element matches .frame");

    const probe = document.createElement("div");

    probe.style.width = "var(--frame-pad)";
    frame.append(probe);

    const pad = probe.getBoundingClientRect().width;

    probe.remove();

    return {
      pad,
      gutter: Number(getComputedStyle(frame, "::after").width.replace("px", "")),
      width: document.documentElement.clientWidth,
    };
  });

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
  await expectEdges(page, [PAGE_TITLE, ...body], line, line.content);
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

async function inList(page: Page, line: Line, shown: Locator): Promise<void> {
  await page.goto("/");
  await pickLayout(page, LIST, "list");
  await expect(shown).toBeVisible();
  await expectListFillsWindow(page, line);
}

async function inOpenItem(page: Page, line: Line): Promise<void> {
  await inList(page, line, page.locator("article.it").first());
  await page.locator("article.it").first().getByRole("link").first().click();
  await expect(page).toHaveURL(/\/items\/\d+$/u);
  await expectListFillsWindow(page, line);
  await page.goto("/");
}

function breaksTheRule(
  { wordmark, button, content }: Line,
  { pad, gutter, width }: Rule,
  { framed }: Scene,
): Array<string> {
  const problems: Array<string> = [];

  if (wordmark !== pad) problems.push(`wordmark ${wordmark} is not the frame padding ${pad}`);

  if (button !== width - gutter - pad) {
    problems.push(`last button ${button} is not ${width} - ${gutter} - ${pad}`);
  }

  if (framed ? content <= wordmark : content !== wordmark) {
    problems.push(`content ${content} against wordmark ${wordmark}, framed ${framed}`);
  }

  return problems;
}

async function lineOfGrid(page: Page, scene: Scene): Promise<Line> {
  await page.goto("/");
  await pickLayout(page, GRID, "grid");
  await expect(page.locator(".lib")).toBeVisible();

  let line: Line | undefined;

  await expect
    .poll(async () => {
      const [wordmark = Number.NaN, button = Number.NaN, content = Number.NaN] = await edgesOf(
        page,
        [WORDMARK, BUTTON, LIBRARY],
      );

      line = { wordmark, button, content };

      return breaksTheRule(line, await ruleOf(page), scene);
    })
    .toEqual([]);

  if (line === undefined) throw new Error("the Library in Grid was never measured");

  return line;
}

const listedPages = (page: Page): ReadonlyArray<() => Promise<void>> => [
  fromMasthead(page, INDEX_PAGE.masthead),
  fromMasthead(page, HIGHLIGHTS_PAGE.masthead),
  fromMasthead(page, PROPOSALS_PAGE.masthead),
  fromMasthead(page, LOG_PAGE.masthead),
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

async function everyScreen(page: Page, scene: Scene): Promise<void> {
  const line = await lineOfGrid(page, scene);

  await expectEdges(page, [LIBRARY], line, line.content);
  await expectPages(page, [...listedPages(page), fromMasthead(page, TODAY_PAGE.masthead)], line);
  await expectPage(
    page,
    async () => {
      await openFromMasthead(page, INDEX_PAGE.masthead);
      await page.locator('a[href^="/topics/"]').first().click();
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

async function emptyScreens(page: Page, scene: Scene): Promise<void> {
  const line = await lineOfGrid(page, scene);
  const heading = page.getByRole("heading", { name: EMPTY_LIST.heading, exact: true });

  await expect(heading).toBeVisible();
  await expectEdges(page, [EMPTY_HEADING], line, line.content);
  await expectPages(page, listedPages(page), line, [PAGE_BODY, EMPTY_HEADING]);
  await inList(page, line, heading);
}

export async function emptyScreensStayPut(page: Page): Promise<void> {
  await page.route(listReads, holdListRead);
  await atViewport(page, WIDER_THAN_THE_FRAME.size, () => emptyScreens(page, WIDER_THAN_THE_FRAME));
  await atViewport(page, NOT_WIDER.size, () => emptyScreens(page, NOT_WIDER));
  await page.unroute(listReads, holdListRead);
}

export async function frameStaysPut(page: Page): Promise<void> {
  await atViewport(page, WIDER_THAN_THE_FRAME.size, () => everyScreen(page, WIDER_THAN_THE_FRAME));
  await atViewport(page, NOT_WIDER.size, () => everyScreen(page, NOT_WIDER));
}
