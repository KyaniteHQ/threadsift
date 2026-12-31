import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { DEFAULTS } from "../../design/system/settings.ts";
import { builtCss } from "../built-css.ts";
import { REPOSITORY_ROOT } from "../repository.ts";
import { requireSameYear } from "../sample-instance/clock.ts";
import { launchRig } from "../sample-instance/rig.ts";
import type { Rig } from "../sample-instance/rig.ts";
import { buildApp, inScratch } from "../sample-instance/scratch.ts";
import { seeded } from "../sample-instance/seeded.ts";
import type { Seeded } from "../sample-instance/seeded.ts";
import { dropFocus, onSignedInPage } from "../sample-instance/signed-in-page.ts";

const IMAGE = join(REPOSITORY_ROOT, "docs", "assets", "social-preview.png");

const CARD = { width: 1280, height: 640, scale: 1 } as const;

const APP_WINDOW = { width: 420, height: 1000, scale: 1.5 } as const;

const GITHUB_BYTE_LIMIT = 1_000_000;

const HEADLINE = "A reading library that keeps the useful parts";

const FACTS = "Self-hosted and open source";

const FACES = [
  {
    family: "Besley Variable",
    weight: "400 900",
    file: "@fontsource-variable/besley/files/besley-latin-wght-normal.woff2",
  },
  {
    family: "Atkinson Hyperlegible Next Variable",
    weight: "200 800",
    file: "@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2",
  },
] as const;

const dataUrl = (type: string, base64: string) => `data:${type};base64,${base64}`;

const fileOf = (path: string, encoding: "base64" | "utf8") =>
  readFileSync(join(REPOSITORY_ROOT, path), encoding);

function captureList(rig: Readonly<Rig>, { instance }: Seeded): Promise<string> {
  return onSignedInPage(rig, instance, APP_WINDOW, DEFAULTS, async ({ page, settled }) => {
    const list = page.getByRole("main").locator("section").first();

    await page.goto(instance.base);
    await list.waitFor();
    await settled();
    await page.evaluate(dropFocus);
    const box = await list.boundingBox();

    if (box === null) throw new Error("The list is not on screen.");
    const shown = await page.screenshot({
      clip: { x: 0, y: box.y, width: APP_WINDOW.width, height: CARD.height / APP_WINDOW.scale },
    });

    return shown.toString("base64");
  });
}

function cardPage(listPng: string): string {
  const faces = FACES.map(
    ({ family, weight, file }) =>
      `@font-face { font-family: "${family}"; font-weight: ${weight}; src: url(${dataUrl("font/woff2", fileOf(`node_modules/${file}`, "base64"))}); }`,
  );
  const styles = [builtCss(), fileOf("tools/social-preview/card.css", "utf8")];

  return `<!doctype html><html data-theme="light"><meta charset="utf-8"><style>${[...styles, ...faces].join("\n")}</style>
<body class="card">
<div class="card-words">
<img class="card-icon" src="${dataUrl("image/svg+xml", fileOf("web/public/icon.svg", "base64"))}" alt="">
<div class="wordmark">Threadsift</div>
<p class="card-headline">${HEADLINE}</p>
<p class="card-facts">${FACTS}</p>
</div>
<div class="card-list"><img src="${dataUrl("image/png", listPng)}" alt=""></div>
</body></html>`;
}

async function requireCardReady(families: ReadonlyArray<string>): Promise<void> {
  await document.fonts.ready;
  await Promise.all(Array.from(document.images, (image) => image.decode()));
  const used = new Set(
    [...document.fonts].flatMap(({ family, status }) => (status === "loaded" ? [family] : [])),
  );
  const unused = families.filter((family) => !used.has(family));

  if (unused.length > 0) throw new Error(`The card does not use ${unused.join(", ")}.`);
}

function renderCard(rig: Readonly<Rig>, listPng: string): Promise<Buffer> {
  return rig.inContext(CARD, async (context) => {
    const page = await context.newPage();

    await page.setContent(cardPage(listPng));
    await page.evaluate(
      requireCardReady,
      FACES.map(({ family }) => family),
    );

    return page.screenshot();
  });
}

buildApp(REPOSITORY_ROOT);

await inScratch("threadsift-social-preview-", async (scratch, held) => {
  const { rig } = held.own(await launchRig(scratch), "browser", (launched) => launched.close());
  const card = await renderCard(
    rig,
    await captureList(rig, await seeded(REPOSITORY_ROOT, rig, held)),
  );

  if (card.byteLength >= GITHUB_BYTE_LIMIT) {
    throw new Error(
      `The image is ${String(card.byteLength)} bytes, and GitHub takes less than 1 MB.`,
    );
  }
  requireSameYear();
  writeFileSync(IMAGE, card);
});
