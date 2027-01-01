import { expect } from "@playwright/test";
import type { Frame, Page } from "@playwright/test";

import { DIAGRAM_PATH } from "../src/core/contract/diagram-address.ts";
import { DIAGRAM } from "../web/src/reader/reader-text.ts";
import { ARTICLE_LENGTH_FILLER, readyItem } from "./saved-item.ts";

const ELSEWHERE = "https://diagram-leak.invalid";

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
    refused(scope.evaluate(async () => (await fetch("/api/session")).status)),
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

async function probed(page: Page): Promise<void> {
  const browser = page.context().browser();

  if (browser === null) throw new Error("The page has no browser.");

  const context = await browser.newContext({
    baseURL: new URL(page.url()).origin,
    storageState: await page.context().storageState(),
  });
  const probe = await context.newPage();

  await context.route(`${ELSEWHERE}/**`, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
    }),
  );

  await probe.goto(page.url());
  await expect(probe.locator("[data-drawn]")).toHaveCount(2);

  const [frame] = diagramFrames(probe);

  if (frame === undefined) throw new Error("The page has no diagram frame.");

  expect(await refusals(frame), "the frame in the page").toEqual(ALL_REFUSED);
  expect(await reachesPage(frame), "the page around the frame").toEqual([true, true]);
  await frame.evaluate((elsewhere) => {
    window.location.href = elsewhere;
  }, ELSEWHERE);
  await expect(probe.locator("[data-drawn]"), "a frame that leaves is taken away").toHaveCount(1);

  await probe.goto(DIAGRAM_PATH);
  expect(await refusals(probe), "the page of the frame, opened by its address").toEqual(
    ALL_REFUSED,
  );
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
