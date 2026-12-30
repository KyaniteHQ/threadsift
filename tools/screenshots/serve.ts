import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { REPOSITORY_ROOT } from "../repository.ts";
import { startInstance } from "../sample-instance/instance.ts";
import type { Instance } from "../sample-instance/instance.ts";
import type { Resources } from "../sample-instance/resources.ts";
import { buildApp, inScratch, untilStopped } from "../sample-instance/scratch.ts";
import { seedTidying } from "../sample-instance/seed-tidying.ts";
import { seedWaitingLinks } from "../sample-instance/seed-waiting-links.ts";
import { seededInstance } from "../sample-instance/seeded.ts";
import { cookieOf } from "../sample-instance/signed-in-page.ts";
import type { BrowserInstance, Info } from "./info.ts";

const [infoFile] = process.argv.slice(2);

const browserInstance = (instance: Instance): BrowserInstance => ({
  base: instance.base,
  cookie: cookieOf(instance),
});

async function seededInfo(scratch: string, held: Resources): Promise<Info> {
  const emptyFolder = join(scratch, "empty-library");

  mkdirSync(emptyFolder);

  const [{ instance, ids }, empty] = await Promise.all([
    seededInstance(REPOSITORY_ROOT, scratch, held),
    startInstance(REPOSITORY_ROOT, emptyFolder, held),
  ]);

  seedWaitingLinks(instance);
  seedTidying(instance);

  return {
    ...browserInstance(instance),
    ownerKey: instance.ownerKey,
    ids,
    empty: browserInstance(empty),
  };
}

if (infoFile === undefined) {
  process.stderr.write("usage: node tools/screenshots/serve.ts <info file>\n");
  process.exit(2);
}

buildApp(REPOSITORY_ROOT);

await inScratch("threadsift-screenshots-", async (scratch, held) => {
  const info = await seededInfo(scratch, held);

  rmSync(infoFile, { force: true });
  held.own(infoFile, "info file", (written) => {
    rmSync(written, { force: true });

    return Promise.resolve();
  });
  writeFileSync(infoFile, JSON.stringify(info), { flag: "wx", mode: 0o600 });
  process.stdout.write(`${info.base}\n`);
  await untilStopped();
});
