import { expect } from "@playwright/test";
import type { Frame, Page } from "@playwright/test";

import { DIAGRAM_PATH } from "../src/core/contract/diagram-address.ts";
import type { DrawRequest } from "../web/src/reader/diagram-messages.ts";
import { DIAGRAM } from "../web/src/reader/reader-text.ts";
import { ARTICLE_LENGTH_FILLER, readyItem } from "./saved-item.ts";

const ELSEWHERE = "https://diagram-leak.invalid";

const MARK = "?from-the-frame";

const OWN = `/api/session${MARK}`;

const fenced = (code: string): string => `\`\`\`mermaid\n${code}\n\`\`\``;

const HOSTILE = `%%{init: {"securityLevel": "loose", "imageLabels": true, "themeCSS": "@import url(${ELSEWHERE}/a.css);", "fontFamily": "x; src: url(${ELSEWHERE}/f.woff2)"}}%%
flowchart LR
  a["<img src='${ELSEWHERE}/p.png' onerror='document.title = 1'>"] --> b["<script>document.title = 2</script>"]
  b --> c["<a href='javascript:document.title = 3'>A link</a>"]
  c --> d@{ img: "${ELSEWHERE}/i.png", label: "A picture" }
  click a href "javascript:document.title = 4"
  click b href "${ELSEWHERE}/link" _top
  click c call alert()`;

const DRAWN = "flowchart LR\n  one[First words] --> two[Last words]";

const PAGE_WITH_DIAGRAMS = {
  url: "https://example.com/guides/diagrams",
  page: {
    title: "A page with diagrams",
    markdown: [
      ARTICLE_LENGTH_FILLER,
      ...[DRAWN, HOSTILE, "flowchart LR\n  one --> ["].map((code) => fenced(code)),
    ].join("\n\n"),
  },
};

const refused = (work: Promise<unknown>): Promise<boolean> =>
  work.then(
    () => false,
    () => true,
  );

function refusals(scope: Frame | Page) {
  return Promise.all([
    refused(scope.evaluate(() => document.cookie)),
    refused(scope.evaluate(() => localStorage.length)),
    refused(scope.evaluate(async (url) => (await fetch(url, { mode: "no-cors" })).type, OWN)),
    refused(scope.evaluate(async (url) => (await fetch(url, { mode: "no-cors" })).type, ELSEWHERE)),
    refused(
      scope.evaluate(async (src) => {
        await Object.assign(new Image(), { src }).decode();
      }, `${ELSEWHERE}/probe.png`),
    ),
    refused(
      scope.evaluate((url) => {
        if (window.open(url) === null) throw new Error("No window opened.");
      }, ELSEWHERE),
    ),
    refused(
      scope.evaluate(() => {
        const script = document.createElement("script");

        script.textContent = "document.title = 'ran'";
        document.body.append(script);

        if (document.title !== "ran") throw new Error("The script did not run.");
      }),
    ),
  ]);
}

const ALL_REFUSED = Array.from({ length: 7 }, () => true);

function reachesPage(frame: Frame) {
  return Promise.all([
    refused(frame.evaluate(() => window.parent.document.title)),
    refused(
      frame.evaluate((url) => {
        if (window.top !== null) window.top.location.href = url;
      }, ELSEWHERE),
    ),
  ]);
}

const diagramFrames = (page: Page): ReadonlyArray<Frame> =>
  page.frames().filter((frame) => new URL(frame.url(), page.url()).pathname === DIAGRAM_PATH);

const HOLE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 40"><foreignObject><meta xmlns="http://www.w3.org/1999/xhtml" http-equiv="refresh" content="0;url=${OWN}"/></foreignObject><text y="20">Through a hole</text></svg>`;

const PLAIN = "#808080";

const REDRAW = {
  turn: 1000,
  text: "flowchart LR",
  colors: {
    background: PLAIN,
    surface: PLAIN,
    text: PLAIN,
    line: PLAIN,
    hues: [PLAIN, PLAIN, PLAIN, PLAIN],
    dark: false,
  },
} satisfies DrawRequest;

async function drawsThroughHole(page: Page, frame: Frame): Promise<void> {
  await frame.evaluate((svg) => {
    Reflect.set(globalThis, "mermaid", { render: () => Promise.resolve({ svg }) });
  }, HOLE);
  await page
    .locator("iframe")
    .first()
    .evaluate((element, request) => {
      if (element instanceof HTMLIFrameElement) element.contentWindow?.postMessage(request, "*");
    }, REDRAW);
  await expect(frame.getByText("Through a hole")).toBeVisible();
  await expect(frame.locator("body meta")).toHaveCount(0);
}

const leave = (frame: Frame, url: string): Promise<void> =>
  frame.evaluate((to) => {
    window.location.href = to;
  }, url);

async function probed(page: Page): Promise<void> {
  const browser = page.context().browser();

  if (browser === null) throw new Error("The page has no browser.");

  const context = await browser.newContext({
    baseURL: new URL(page.url()).origin,
    storageState: await page.context().storageState(),
  });
  const probe = await context.newPage();
  const sent: Array<string> = [];

  await context.route(`${ELSEWHERE}/**`, async (route) => {
    sent.push(route.request().url());
    await route.fulfill({
      contentType: "image/svg+xml",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
    });
  });
  await context.route(
    ({ search }) => search === MARK,
    async (route) => {
      sent.push(route.request().url());
      await route.continue();
    },
  );

  await probe.goto(page.url());
  await expect(probe.locator("[data-drawn]")).toHaveCount(2);

  const [first, second] = diagramFrames(probe);

  if (first === undefined || second === undefined) throw new Error("A diagram has no frame.");

  expect(await refusals(first), "the frame in the page").toEqual(ALL_REFUSED);
  expect(await reachesPage(first), "the page around the frame").toEqual([true, true]);
  await drawsThroughHole(probe, first);
  await leave(first, ELSEWHERE);
  await expect(probe.locator("[data-drawn]"), "a frame that leaves is taken away").toHaveCount(1);
  expect(sent, "the frame asked for nothing").toEqual([]);

  const landed = probe.waitForResponse((response) => response.url().endsWith(MARK));

  await leave(second, OWN);
  expect(await (await landed).request().allHeaders(), "without the session").not.toHaveProperty(
    "cookie",
  );
  await expect(probe.locator("[data-drawn]")).toHaveCount(0);

  sent.length = 0;
  await probe.goto(DIAGRAM_PATH);
  expect(await refusals(probe), "the page of the frame, opened by its address").toEqual(
    ALL_REFUSED,
  );
  expect(sent, "the page opened by its address asked for nothing").toEqual([]);
  await context.close();
}

export async function diagramsStayClosed(page: Page): Promise<void> {
  const id = await readyItem(page.request, PAGE_WITH_DIAGRAMS);
  const left: Array<string> = [];

  page.context().on("request", (request) => {
    if (request.url().startsWith(ELSEWHERE)) left.push(request.url());
  });

  await page.goto(`/items/${String(id)}`);

  const blocks = page.locator(".code:has(> .drawing)");
  const drawings = page.getByTitle(DIAGRAM.name, { exact: true });

  await blocks.last().scrollIntoViewIfNeeded();
  await expect(page.locator("[data-drawn]")).toHaveCount(2);
  await expect(page.locator("iframe")).toHaveCount(2);
  await expect(blocks.last().locator("pre")).toBeVisible();
  await expect(blocks.first().locator("pre")).toBeHidden();
  await expect(drawings.first().contentFrame().getByText("Last words")).toBeVisible();
  await expect(
    drawings.last().contentFrame().locator("a, image, script, foreignObject"),
  ).toHaveCount(0);
  await blocks.first().getByRole("button", { name: DIAGRAM.showCode, exact: true }).click();
  await expect(blocks.first().locator("pre")).toBeVisible();
  expect(left, "the diagrams asked for nothing").toEqual([]);

  await probed(page);
}
