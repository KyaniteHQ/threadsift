import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { chromium } from "@playwright/test";

const root = resolve(import.meta.dirname, "..");
const SOURCE_FILE = "design/system/icon.svg";
const OUTPUTS: readonly { file: string; size: number }[] = [
  { file: "web/public/icon-32.png", size: 32 },
  { file: "web/public/icon-192.png", size: 192 },
  { file: "web/public/icon-512.png", size: 512 },
  { file: "web/public/icon-maskable-512.png", size: 512 },
  { file: "web/public/apple-touch-icon.png", size: 180 },
  { file: "extension/public/icon/16.png", size: 16 },
  { file: "extension/public/icon/32.png", size: 32 },
  { file: "extension/public/icon/48.png", size: 48 },
  { file: "extension/public/icon/128.png", size: 128 },
];

function replacedOnce(text: string, pattern: string, replacement: string): string {
  const count = text.match(new RegExp(pattern, "gu"))?.length ?? 0;

  if (count !== 1) {
    throw new Error(`${SOURCE_FILE} holds ${String(count)} of ${pattern}, not 1`);
  }

  return text.replace(new RegExp(pattern, "u"), replacement);
}

function themedPage(source: string): string {
  const tokens = readFileSync(resolve(root, "design/system/tokens.css"), "utf8");

  return `<!doctype html><style>${tokens}
.ground { fill: var(--acc-soft); } .mark { fill: var(--text); }</style>
<div class="app" data-theme="light" data-accent="moss">${source}</div>`;
}

function outputPath(file: string): string {
  const path = resolve(root, file);
  mkdirSync(dirname(path), { recursive: true });
  process.stdout.write(`${file}\n`);

  return path;
}

const source = readFileSync(resolve(root, SOURCE_FILE), "utf8");
const browser = await chromium.launch();

try {
  const page = await browser.newPage();
  await page.setContent(themedPage(source));

  const fill = (selector: string) =>
    page.locator(selector).evaluate((element) => getComputedStyle(element).fill);
  const svg = replacedOnce(
    replacedOnce(source, 'class="ground"', `fill="${await fill(".ground")}"`),
    'class="mark"',
    `fill="${await fill(".mark")}"`,
  );
  writeFileSync(outputPath("web/public/icon.svg"), svg);

  await Promise.all(
    OUTPUTS.map(async ({ file, size }) => {
      const icon = await browser.newPage({ viewport: { width: size, height: size } });
      await icon.setContent(
        `<!doctype html><body style="margin: 0">${svg.replace("<svg ", `<svg width="${String(size)}" height="${String(size)}" `)}</body>`,
      );
      writeFileSync(
        outputPath(file),
        await icon.screenshot({
          clip: { x: 0, y: 0, width: size, height: size },
          omitBackground: true,
        }),
      );
    }),
  );
} finally {
  await browser.close();
}
