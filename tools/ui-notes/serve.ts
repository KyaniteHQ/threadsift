import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { buildApp, inScratch, untilStopped } from "../readme-images/scratch.ts";
import { seededInstance } from "../readme-images/seeded.ts";
import { readClosedIds } from "./closed-notes.ts";
import { APP_PORT, startDevServer } from "./dev-server.ts";
import { applyLook, readLook } from "./look-file.ts";
import { startNoteServer } from "./note-server.ts";
import { showPort, tailnetHost } from "./show-link.ts";
import { withStopDeadline } from "./stop-deadline.ts";

const ROOT = join(import.meta.dirname, "..", "..");

await inScratch("threadsift-ui-notes-", async (scratch, owned) => {
  const held = withStopDeadline(owned);
  const closed = readClosedIds();
  const wantedLook = readLook(process.env["THREADSIFT_UI_NOTES_LOOK"]);
  const host = await tailnetHost();

  held.own(await startNoteServer(), (server) => server.stop());

  buildApp(ROOT);

  const { instance } = await seededInstance(ROOT, scratch, held);
  const look = await applyLook(instance, wantedLook);
  const keyFile = join(scratch, "owner-key");

  writeFileSync(keyFile, instance.ownerKey, { flag: "wx", mode: 0o600 });

  held.own(await startDevServer(ROOT, instance, host, closed), (dev) => dev.stop());

  const shown = held.own(await showPort(APP_PORT), (link) => link.stop());

  process.stdout.write(`${look}\nOwner key file: ${keyFile}\nUI notes: ${shown.link}\n`);
  await untilStopped();
});
