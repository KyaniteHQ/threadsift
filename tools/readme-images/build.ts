import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { REPOSITORY_ROOT } from "../repository.ts";
import { requireDaysInYear } from "../sample-instance/clock.ts";
import { buildApp, inScratch } from "../sample-instance/scratch.ts";
import { requireMagick } from "./frame.ts";
import { produce } from "./produce.ts";

const ASSETS = join(REPOSITORY_ROOT, "docs", "assets");

requireMagick();
requireDaysInYear();
buildApp(REPOSITORY_ROOT);

await inScratch("threadsift-readme-images-", async (scratch, held) => {
  const out = join(scratch, "assets");

  mkdirSync(out);
  await produce(REPOSITORY_ROOT, scratch, out, held);
  requireDaysInYear();
  for (const name of readdirSync(out)) copyFileSync(join(out, name), join(ASSETS, name));
});
