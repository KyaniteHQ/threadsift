import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { launchRig, type Rig } from "../readme-images/rig.ts";
import { buildApp, inScratch } from "../readme-images/scratch.ts";
import { type Seeded, seeded } from "../readme-images/seeded.ts";

const ROOT = join(import.meta.dirname, "..", "..");

const IMAGE = join(ROOT, "docs", "assets", "social-preview.png");

const CARD = { width: 1280, height: 640, scale: 1 } as const;

const APP_WINDOW = { width: 1280, height: 800, scale: 1.5 } as const;

const GITHUB_BYTE_LIMIT = 1_000_000;

const HEADLINE = "A reading library that keeps the useful parts";

const FACTS = "Self-hosted · open source";

const FACES = [
  {
    family: "Schibsted Grotesk Variable",
    weight: "400 900",
    file: "@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2",
  },
  {
    family: "Commit Mono",
    weight: "400",
    file: "@fontsource/commit-mono/files/commit-mono-latin-400-normal.woff2",
  },
] as const;

interface AppParts {
  readonly wordmark: string;
  readonly listPng: string;
}

const dataUrl = (type: string, base64: string) => `data:${type};base64,${base64}`;

const fileOf = (path: string, encoding: "base64" | "utf8") =>
  readFileSync(join(ROOT, path), encoding);

async function captureApp(rig: Readonly<Rig>, { instance, ids }: Seeded): Promise<AppParts> {
  const context = await rig.newContext(APP_WINDOW);

  try {
    await context.setExtraHTTPHeaders({ cookie: instance.cookie });
    const page = await context.newPage();

    await page.goto(`${instance.base}/items/${String(ids["four-bay"])}`);
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      for (const handle of document.querySelectorAll(".split")) handle.remove();
    });
    const wordmark = await page.locator(".masthead .wordmark").innerHTML();
    const firstRow = await page.locator("main.list article").first().boundingBox();

    if (firstRow === null) throw new Error("The Item list is not on screen.");
    const list = await page.screenshot({
      animations: "disabled",
      clip: {
        x: firstRow.x,
        y: firstRow.y,
        width: firstRow.width,
        height: CARD.height / APP_WINDOW.scale,
      },
    });

    return { wordmark, listPng: list.toString("base64") };
  } finally {
    await context.close();
  }
}

function cardPage({ wordmark, listPng }: AppParts): string {
  const faces = FACES.map(
    ({ family, weight, file }) =>
      `@font-face { font-family: "${family}"; font-weight: ${weight}; src: url(${dataUrl("font/woff2", fileOf(`node_modules/${file}`, "base64"))}); }`,
  );
  const styles = [
    "design/system/tokens.css",
    "design/system/components.css",
    "tools/social-preview/card.css",
  ].map((path) => fileOf(path, "utf8"));

  return `<!doctype html><meta charset="utf-8"><style>${[...faces, ...styles].join("\n")}</style>
<body><div class="app card" data-theme="light" data-accent="moss">
<div class="card-words">
<img class="card-icon" src="${dataUrl("image/svg+xml", fileOf("web/public/icon.svg", "base64"))}" alt="">
<div class="wordmark">${wordmark}</div>
<p class="card-headline">${HEADLINE}</p>
<p class="card-facts">${FACTS}</p>
</div>
<div class="card-list"><img src="${dataUrl("image/png", listPng)}" alt=""></div>
</div></body>`;
}

async function requireFacesInUse(families: readonly string[]): Promise<void> {
  await document.fonts.ready;
  const used = new Set(
    [...document.fonts].flatMap(({ family, status }) => (status === "loaded" ? [family] : [])),
  );
  const unused = families.filter((family) => !used.has(family));

  if (unused.length > 0) throw new Error(`The card does not use ${unused.join(", ")}.`);
}

async function renderCard(rig: Readonly<Rig>, parts: AppParts): Promise<Buffer> {
  const context = await rig.newContext(CARD);

  try {
    const page = await context.newPage();

    await page.setContent(cardPage(parts));
    await page.evaluate(
      requireFacesInUse,
      FACES.map(({ family }) => family),
    );

    return await page.screenshot();
  } finally {
    await context.close();
  }
}

buildApp(ROOT);

await inScratch("threadsift-social-preview-", async (scratch, held) => {
  const { rig } = held.own(await launchRig(scratch), (launched) => launched.close());
  const card = await renderCard(rig, await captureApp(rig, await seeded(ROOT, rig, held)));

  if (card.byteLength >= GITHUB_BYTE_LIMIT) {
    throw new Error(
      `The image is ${String(card.byteLength)} bytes, and GitHub takes less than 1 MB.`,
    );
  }
  writeFileSync(IMAGE, card);
});
