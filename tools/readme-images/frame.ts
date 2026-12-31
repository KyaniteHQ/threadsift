import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

import { builtCss } from "../built-css.ts";
import { SCALE } from "../sample-instance/rig.ts";
import type { Rig } from "../sample-instance/rig.ts";
import type { Theme } from "./views.ts";

const PNG_WIDTH_AT = 16;

const STAGE_WIDTH = 4000;

const QUALITY = "92";

const MAGICK_MS = 60_000;

function cssWidth(raw: string): number {
  return readFileSync(raw).readUInt32BE(PNG_WIDTH_AT) / SCALE;
}

interface Framed {
  readonly raws: ReadonlyArray<string>;
  readonly theme: Theme;
  readonly columns?: number;
  readonly width?: number;
}

function pageOf({ raws, theme, columns = 1, width }: Framed): string {
  const style = pathToFileURL(join(import.meta.dirname, "frame.css")).href;
  const windows = raws
    .map(
      (raw) =>
        `<div class="window"><img src="${pathToFileURL(raw).href}" width="${String(width ?? cssWidth(raw))}"></div>`,
    )
    .join("");

  return `<!doctype html><html data-theme="${theme}"><style>${builtCss()}</style><link rel="stylesheet" href="${style}"><body><div class="stage" id="stage" style="--columns: ${String(columns)}"><div class="glow a" data-topic="4"></div><div class="glow b" data-topic="1"></div>${windows}</div></body></html>`;
}

export function requireMagick(): void {
  try {
    const formats = execFileSync("magick", ["-list", "format"], {
      encoding: "utf8",
      timeout: MAGICK_MS,
    });

    if (!/^\s*WEBP\b/mu.test(formats)) throw new Error("no WebP");
  } catch (error) {
    throw new Error(
      "ImageMagick with WebP support is missing: `magick -list format` must list WEBP. Install ImageMagick and run the tool again.",
      { cause: error },
    );
  }
}

export async function frame(rig: Readonly<Rig>, framed: Framed, out: string): Promise<void> {
  const page = join(rig.scratch, `${basename(out)}.html`);
  const png = join(rig.scratch, `${basename(out)}.png`);

  writeFileSync(page, pageOf(framed));
  await rig.inContext(
    { width: STAGE_WIDTH, height: STAGE_WIDTH, scale: SCALE },
    async (context) => {
      const tab = await context.newPage();

      await tab.goto(pathToFileURL(page).href);
      await tab.evaluate(() => document.fonts.ready);
      await tab.locator("#stage").screenshot({ path: png });
    },
  );
  execFileSync(
    "magick",
    [png, "-strip", "-quality", QUALITY, "-define", "webp:use-sharp-yuv=true", out],
    { timeout: MAGICK_MS },
  );
}
