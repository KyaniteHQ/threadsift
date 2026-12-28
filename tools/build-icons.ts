import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { chromium } from "@playwright/test";

import { bestEffort, withCleanup } from "../src/core/kernel/failure-log.ts";

const root = resolve(import.meta.dirname, "..");
const SOURCE_FILE = "design/system/icon.svg";
const MASKABLE_SIZE = 512;
const OUTPUTS: ReadonlyArray<{ file: string; size: number }> = [
  { file: "web/public/icon-32.png", size: 32 },
  { file: "web/public/icon-192.png", size: 192 },
  { file: "web/public/icon-512.png", size: 512 },
  { file: "web/public/icon-maskable-512.png", size: MASKABLE_SIZE },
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

  return text.replace(new RegExp(pattern, "u"), () => replacement);
}

function filledPage(source: string): string {
  return `<!doctype html><style>.ground { fill: oklch(0.935 0.035 145); } .mark { fill: oklch(0.22 0.005 180); }</style>${source}`;
}

async function checkMaskable({
  foreground,
  size,
}: Readonly<{ foreground: string; size: number }>): Promise<void> {
  const image = new Image();
  image.src = `data:image/svg+xml,${encodeURIComponent(foreground)}`;
  await image.decode();

  const context = new OffscreenCanvas(size, size).getContext("2d");
  if (context === null) throw new Error("Cannot measure the maskable icon without a 2D context");

  context.drawImage(image, 0, 0, size, size);
  const { data } = context.getImageData(0, 0, size, size);
  const centre = size / 2;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (data[(y * size + x) * 4 + 3] === 0) continue;
      const dx = Math.abs(x + 0.5 - centre) + 0.5;
      const dy = Math.abs(y + 0.5 - centre) + 0.5;
      if (Math.hypot(dx, dy) > size * 0.4) {
        throw new Error(
          `The mark at (${String(x)}, ${String(y)}) exceeds the maskable safe circle`,
        );
      }
    }
  }
}

function outputPath(file: string): string {
  const path = resolve(root, file);
  mkdirSync(dirname(path), { recursive: true });
  process.stdout.write(`${file}\n`);

  return path;
}

const source = readFileSync(resolve(root, SOURCE_FILE), "utf8");
const browser = await chromium.launch();
const NOT_CLOSED = { event: "browser-not-closed", fields: {} } as const;
const DRAW_MS = 2 * 60_000;

const drawIcons = async (): Promise<void> => {
  const page = await browser.newPage();
  await page.setContent(filledPage(source));

  const fill = (selector: string) =>
    page.locator(selector).evaluate((element) => getComputedStyle(element).fill);
  const svg = replacedOnce(
    replacedOnce(source, 'class="ground"', `fill="${await fill(".ground")}"`),
    'class="mark"',
    `fill="${await fill(".mark")}"`,
  );
  await page.evaluate(checkMaskable, {
    foreground: replacedOnce(source, 'class="ground"', 'fill="none"'),
    size: MASKABLE_SIZE,
  });
  writeFileSync(outputPath("web/public/icon.svg"), svg);

  await Promise.all(
    OUTPUTS.map(async ({ file, size }) => {
      const icon = await browser.newPage({ viewport: { width: size, height: size } });
      await icon.setContent(
        `<!doctype html><body style="margin: 0">${svg.replace("<svg ", () => `<svg width="${String(size)}" height="${String(size)}" `)}</body>`,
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
};

const overdue = setTimeout(() => {
  void bestEffort(NOT_CLOSED, () => browser.close());
}, DRAW_MS);

await withCleanup(NOT_CLOSED, drawIcons, () => {
  clearTimeout(overdue);

  return browser.close();
});
