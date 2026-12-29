import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { SessionStateSchema } from "../../src/core/contract/access-wire.ts";
import { REPOSITORY_ROOT } from "../oxlint/threadsift/shared/bindings.ts";
import { startInstance, startNewInstance } from "../sample-instance/instance.ts";
import type { Instance } from "../sample-instance/instance.ts";
import type { Resources } from "../sample-instance/resources.ts";
import { buildApp, inScratch, untilStopped } from "../sample-instance/scratch.ts";
import { seededInstance } from "../sample-instance/seeded.ts";
import { cookieOf } from "../sample-instance/signed-in-page.ts";
import type { BrowserInstance, Info } from "./info.ts";

const [infoFile, kind] = process.argv.slice(2);

async function browserInstance(instance: Instance): Promise<BrowserInstance> {
  const session = SessionStateSchema.parse(await instance.send("GET", "/api/session"));
  if (session.state !== "signed-in") throw new Error("The sweep needs a signed-in Instance.");
  return { base: instance.base, cookie: cookieOf(instance) };
}

async function seededInfo(scratch: string, held: Resources): Promise<Info> {
  const { instance, ids } = await seededInstance(REPOSITORY_ROOT, scratch, held);

  await instance.send("POST", "/api/tokens", { name: "Layout sweep", scopes: ["read"] });

  const emptyFolder = join(scratch, "empty-library");

  mkdirSync(emptyFolder);

  const empty = await startInstance(REPOSITORY_ROOT, emptyFolder, held);

  return { ...(await browserInstance(instance)), ids, empty: await browserInstance(empty) };
}

if (infoFile === undefined || (kind !== undefined && kind !== "new")) {
  process.stderr.write("usage: node tools/layout-shift/serve.ts <info file> [new]\n");
  process.exit(2);
}

buildApp(REPOSITORY_ROOT);

await inScratch("threadsift-layout-shift-", async (scratch, held) => {
  const info: Info =
    kind === "new"
      ? await startNewInstance(REPOSITORY_ROOT, scratch, held)
      : await seededInfo(scratch, held);

  rmSync(infoFile, { force: true });
  held.own(infoFile, "info file", (written) => {
    rmSync(written, { force: true });

    return Promise.resolve();
  });
  writeFileSync(infoFile, JSON.stringify(info), { flag: "wx", mode: 0o600 });
  process.stdout.write(`${info.base}\n`);
  await untilStopped();
});
