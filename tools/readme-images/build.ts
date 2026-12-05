import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { requireDaysInYear } from "./clock.ts";
import { requireMagick } from "./frame.ts";
import { produce } from "./produce.ts";
import { buildApp, inScratch } from "./scratch.ts";

const ROOT = join(import.meta.dirname, "..", "..");

const ASSETS = join(ROOT, "docs", "assets");

requireMagick();
requireDaysInYear();
buildApp(ROOT);

await inScratch("threadsift-readme-images-", async (scratch, held) => {
  const out = join(scratch, "out");

  mkdirSync(out);
  await produce(ROOT, scratch, out, held);
  requireDaysInYear();
  mkdirSync(ASSETS, { recursive: true });
  for (const name of readdirSync(out)) copyFileSync(join(out, name), join(ASSETS, name));
});
