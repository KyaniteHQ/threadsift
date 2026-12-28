import { execFileSync } from "node:child_process";

const TILE = "640x400!";

const QUALITY = "82";

export const MAGICK_MS = 60_000;

export function shrink(png: string, out: string): void {
  execFileSync("magick", [png, "-strip", "-resize", TILE, "-quality", QUALITY, out], {
    timeout: MAGICK_MS,
  });
}
