import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { buildApp, inScratch, untilStopped } from "../readme-images/scratch.ts";
import { seededInstance } from "../readme-images/seeded.ts";
import { APP_PORT, startDevServer } from "./dev-server.ts";
import { applyLook, readLook } from "./look-file.ts";
import { startNoteServer } from "./note-server.ts";
import { readClosedIds, rememberLinkOrigin } from "./note-state.ts";
import { showPort, tailnetHost } from "./show-link.ts";
import { withStopDeadline } from "./stop-deadline.ts";

const ROOT = join(import.meta.dirname, "..", "..");

await inScratch("threadsift-ui-notes-", async (scratch, owned) => {
  const held = withStopDeadline(owned);
  const wantedLook = readLook(process.env["THREADSIFT_UI_NOTES_LOOK"]);
  const host = await tailnetHost();

  held.own(await startNoteServer(), "note server", (server) => server.stop());

  const closed = readClosedIds();

  buildApp(ROOT);

  const { instance } = await seededInstance(ROOT, scratch, held);
  const look = await applyLook(instance, wantedLook);
  const keyFile = join(scratch, "owner-key");

  writeFileSync(keyFile, instance.ownerKey, { flag: "wx", mode: 0o600 });

  held.own(await startDevServer(ROOT, instance, host, closed), "dev server", (dev) => dev.stop());

  const shown = await showPort(APP_PORT, held);
  const lines = [look, `Owner key file: ${keyFile}`, `UI notes: ${shown.link}`];
  const moved = rememberLinkOrigin(shown.link);

  if (moved !== undefined) lines.push(moved);
  process.stdout.write(`${lines.join("\n")}\n`);
  await untilStopped();
});
