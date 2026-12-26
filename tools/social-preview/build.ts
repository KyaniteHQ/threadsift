import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { DEFAULTS } from "../../design/system/settings.ts";
import { SHELF_TEXT } from "../../web/src/library/shelf-text.ts";
import { requireSameYear } from "../sample-instance/clock.ts";
import { launchRig } from "../sample-instance/rig.ts";
import type { Rig } from "../sample-instance/rig.ts";
import { buildApp, inScratch } from "../sample-instance/scratch.ts";
import { seeded } from "../sample-instance/seeded.ts";
import type { Seeded } from "../sample-instance/seeded.ts";
import { onSignedInPage } from "../sample-instance/signed-in-page.ts";
import { systemCss } from "../system-css.ts";

const ROOT = join(import.meta.dirname, "..", "..");

const IMAGE = join(ROOT, "docs", "assets", "social-preview.png");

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

interface AppParts {
  readonly wordmark: string;
  readonly shelfPng: string;
}

const dataUrl = (type: string, base64: string) => `data:${type};base64,${base64}`;

const fileOf = (path: string, encoding: "base64" | "utf8") =>
  readFileSync(join(ROOT, path), encoding);

function captureApp(rig: Readonly<Rig>, { instance }: Seeded): Promise<AppParts> {
  return onSignedInPage(rig, instance, APP_WINDOW, DEFAULTS, async ({ page, settled }) => {
    const wordmark = page.locator(".masthead .wordmark");
    const shelf = page.getByRole("region", { name: SHELF_TEXT.name, exact: true });

    await page.goto(instance.base);
    await wordmark.waitFor();
    await shelf.waitFor();
    await settled();
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    const box = await shelf.boundingBox();

    if (box === null) throw new Error("The shelf is not on screen.");
    const shown = await page.screenshot({
      clip: { x: 0, y: box.y, width: APP_WINDOW.width, height: CARD.height / APP_WINDOW.scale },
    });

    return { wordmark: await wordmark.innerHTML(), shelfPng: shown.toString("base64") };
  });
}

function cardPage({ wordmark, shelfPng }: AppParts): string {
  const faces = FACES.map(
    ({ family, weight, file }) =>
      `@font-face { font-family: "${family}"; font-weight: ${weight}; src: url(${dataUrl("font/woff2", fileOf(`node_modules/${file}`, "base64"))}); }`,
  );
  const styles = [systemCss(), fileOf("tools/social-preview/card.css", "utf8")];

  return `<!doctype html><meta charset="utf-8"><style>${[...faces, ...styles].join("\n")}</style>
<body><div class="app card" data-theme="light">
<div class="card-words">
<img class="card-icon" src="${dataUrl("image/svg+xml", fileOf("web/public/icon.svg", "base64"))}" alt="">
<div class="wordmark">${wordmark}</div>
<p class="card-headline">${HEADLINE}</p>
<p class="card-facts">${FACTS}</p>
</div>
<div class="card-shelf"><img src="${dataUrl("image/png", shelfPng)}" alt=""></div>
</div></body>`;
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

function renderCard(rig: Readonly<Rig>, parts: AppParts): Promise<Buffer> {
  return rig.inContext(CARD, async (context) => {
    const page = await context.newPage();

    await page.setContent(cardPage(parts));
    await page.evaluate(
      requireCardReady,
      FACES.map(({ family }) => family),
    );

    return page.screenshot();
  });
}

buildApp(ROOT);

await inScratch("threadsift-social-preview-", async (scratch, held) => {
  const { rig } = held.own(await launchRig(scratch), "browser", (launched) => launched.close());
  const card = await renderCard(rig, await captureApp(rig, await seeded(ROOT, rig, held)));

  if (card.byteLength >= GITHUB_BYTE_LIMIT) {
    throw new Error(
      `The image is ${String(card.byteLength)} bytes, and GitHub takes less than 1 MB.`,
    );
  }
  requireSameYear();
  writeFileSync(IMAGE, card);
});
