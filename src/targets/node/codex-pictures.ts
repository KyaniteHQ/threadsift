import { createReadStream, existsSync } from "node:fs";
import type { Dirent } from "node:fs";
import { readdir, realpath, rm } from "node:fs/promises";
import { join, sep } from "node:path";

import { sniffImageType } from "../../core/contract/image-type.ts";
import type { PictureRun } from "../../core/kernel/ai-runtime.ts";
import { readWithin } from "../../core/kernel/capped.ts";
import { bestEffort, readOrAssume, report } from "../../core/kernel/failure-log.ts";
import type { ProcessEnd } from "./cli-process.ts";
import { codexHomeOf } from "./codex-home.ts";
import type { CodexHome } from "./codex-home.ts";
import { threadOf, turnCompleted } from "./codex-protocol.ts";
import { exitCode } from "./slotted-cli.ts";

const PICTURES_FOLDER = "generated_images";
const NOT_REMOVED = { event: "codex-pictures-not-removed", fields: {} } as const;
const PNG_MAX_BYTES = 16 * 1024 * 1024;
const LONG_SIDE = 768;
const WEBP_QUALITY = 80;

async function entryIn(folder: string, wanted: (entry: Readonly<Dirent>) => boolean) {
  const entry = (await readdir(folder, { withFileTypes: true })).find((found) => wanted(found));

  return entry === undefined ? null : join(folder, entry.name);
}

function folderIn(parent: string, name: string | undefined) {
  return entryIn(parent, (entry) => entry.isDirectory() && entry.name === name);
}

export async function leftPicturesRemoved(codex: Readonly<CodexHome>): Promise<void> {
  await bestEffort(NOT_REMOVED, async () => {
    const home = codexHomeOf(codex);
    const pictures = join(home, PICTURES_FOLDER);

    if (!existsSync(pictures)) return;

    const [realHome, realData] = await Promise.all([realpath(home), realpath(codex.dataDir)]);

    if (realHome.startsWith(realData + sep)) await rm(pictures, { recursive: true, force: true });
  });
}

export async function takenPicture(
  codexHome: string,
  draw: () => Promise<ProcessEnd>,
): Promise<PictureRun> {
  const { default: sharp } = await import("sharp");
  const end = await draw();
  const stdout = "stdout" in end ? end.stdout : "";
  const root = await folderIn(codexHome, PICTURES_FOLDER);
  const folder = root === null ? null : await folderIn(root, threadOf(stdout));

  if (folder !== null) {
    const webp = await readOrAssume(null, { event: "picture-unreadable", fields: {} }, async () => {
      const file = await entryIn(folder, (entry) => entry.isFile());
      const png = file === null ? null : await readWithin(createReadStream(file), PNG_MAX_BYTES);

      if (png === null || sniffImageType(png) !== "image/png") return null;

      return sharp(png)
        .resize({ width: LONG_SIDE, height: LONG_SIDE, fit: "inside", withoutEnlargement: true })
        .webp({ quality: WEBP_QUALITY })
        .toBuffer();
    });

    await bestEffort(NOT_REMOVED, () => rm(folder, { recursive: true }));

    if (webp !== null) return { kind: "made", webp };
  }

  const kind = turnCompleted(stdout) ? "no-picture" : "failed";

  report("picture-not-made", { reason: kind, ended: end.kind, exit: exitCode(end) });

  return { kind };
}
