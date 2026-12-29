import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { REPOSITORY_ROOT } from "../oxlint/threadsift/shared/bindings.ts";
import { requireDaysInYear } from "../sample-instance/clock.ts";
import { buildApp, inScratch } from "../sample-instance/scratch.ts";
import { requireMagick } from "./frame.ts";
import { produce } from "./produce.ts";

const TARGETS = {
  assets: join(REPOSITORY_ROOT, "docs", "assets"),
  stylePictures: join(REPOSITORY_ROOT, "web", "src", "look", "style-pictures"),
} as const;

requireMagick();
requireDaysInYear();
buildApp(REPOSITORY_ROOT);

await inScratch("threadsift-readme-images-", async (scratch, held) => {
  const out = {
    assets: join(scratch, "assets"),
    stylePictures: join(scratch, "style-pictures"),
  } as const;

  for (const folder of Object.values(out)) mkdirSync(folder);
  await produce(REPOSITORY_ROOT, scratch, out, held);
  requireDaysInYear();
  for (const kind of ["assets", "stylePictures"] as const) {
    for (const name of readdirSync(out[kind])) {
      copyFileSync(join(out[kind], name), join(TARGETS[kind], name));
    }
  }
});
