import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { buildApp, inScratch } from "../readme-images/scratch.ts";
import { seededInstance } from "../readme-images/seeded.ts";
import { STOP_MS, bounded } from "./bounded.ts";
import { APP_PORT, startDevServer, tailnetHost } from "./dev-server.ts";
import { applyLook } from "./look-file.ts";
import { startNoteServer } from "./note-server.ts";
import { showPort } from "./show-link.ts";

const ROOT = join(import.meta.dirname, "..", "..");

await inScratch("threadsift-ui-notes-", async (scratch, held) => {
  held.own(await startNoteServer(), (server) => bounded(STOP_MS, server.stop));

  buildApp(ROOT);

  const { instance } = await seededInstance(ROOT, scratch, held);
  const look = await applyLook(instance, process.env["THREADSIFT_UI_NOTES_LOOK"]);
  const keyFile = join(scratch, "owner-key");

  writeFileSync(keyFile, instance.ownerKey, { flag: "wx", mode: 0o600 });

  const host = tailnetHost(execFileSync("tailscale", ["status", "--json"], { encoding: "utf8" }));

  held.own(await startDevServer(ROOT, instance, host), (dev) => dev.stop());

  const shown = held.own(await showPort(APP_PORT), (link) => bounded(STOP_MS, link.stop));

  process.stdout.write(`${look}\nOwner key file: ${keyFile}\nUI notes: ${shown.link}\n`);
  await new Promise<void>((stopped) => {
    process.once("SIGINT", stopped);
    process.once("SIGTERM", stopped);
  });
});
