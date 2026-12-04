import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { type Instance, startInstance, startNewInstance } from "../readme-images/instance.ts";
import type { Resources } from "../readme-images/resources.ts";
import { launchRig } from "../readme-images/rig.ts";
import { buildApp, inScratch } from "../readme-images/scratch.ts";
import { seeded } from "../readme-images/seeded.ts";
import type { BrowserInstance, Info } from "./info.ts";

const ROOT = join(import.meta.dirname, "..", "..");

const [infoFile, kind] = process.argv.slice(2);

function browserInstance(instance: Instance): BrowserInstance {
  const separator = instance.cookie.indexOf("=");
  return {
    base: instance.base,
    cookie: {
      name: instance.cookie.slice(0, separator),
      value: instance.cookie.slice(separator + 1),
    },
  };
}

async function seededInfo(scratch: string, held: Resources): Promise<Info> {
  const launched = await launchRig(scratch);

  try {
    const { instance, ids } = await seeded(ROOT, launched.rig, held);
    await instance.send("POST", "/api/tokens", { name: "Layout sweep", scopes: ["read"] });
    const emptyFolder = join(scratch, "empty-library");
    mkdirSync(emptyFolder);
    const empty = await startInstance(ROOT, emptyFolder, held);
    return { ...browserInstance(instance), ids, empty: browserInstance(empty) };
  } finally {
    await launched.close();
  }
}

if (infoFile === undefined || (kind !== undefined && kind !== "new")) {
  process.stderr.write("usage: node tools/layout-shift/serve.ts <info file> [new]\n");
  process.exit(2);
}

buildApp(ROOT);

await inScratch("threadsift-layout-shift-", async (scratch, held) => {
  const info: Info =
    kind === "new" ? await startNewInstance(ROOT, scratch, held) : await seededInfo(scratch, held);

  rmSync(infoFile, { force: true });
  held.own(infoFile, (written) => {
    rmSync(written, { force: true });

    return Promise.resolve();
  });
  writeFileSync(infoFile, JSON.stringify(info), { flag: "wx", mode: 0o600 });
  process.stdout.write(`${info.base}\n`);
  await new Promise<void>((stopped) => {
    process.once("SIGINT", stopped);
    process.once("SIGTERM", stopped);
  });
});
