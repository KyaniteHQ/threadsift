import { createReadStream } from "node:fs";
import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";

import { sniffImageType } from "../../core/contract/image-type.ts";
import type { PictureRun } from "../../core/kernel/ai-runtime.ts";
import { readWithin } from "../../core/kernel/capped.ts";
import { readOrAssume, withCleanup } from "../../core/kernel/failure-log.ts";

const PNG_MAX_BYTES = 16 * 1024 * 1024;
const LONG_SIDE = 768;
const WEBP_QUALITY = 80;

const NO_PICTURE: PictureRun = { kind: "no-picture" };
export const NOT_RUN: PictureRun = { kind: "not-run" };

async function shrunk(file: string): Promise<PictureRun> {
  const bytes = await readWithin(createReadStream(file), PNG_MAX_BYTES);

  if (bytes === null || sniffImageType(bytes) !== "image/png") return NO_PICTURE;

  const { default: sharp } = await import("sharp");

  return readOrAssume(NO_PICTURE, { event: "picture-unreadable", fields: {} }, async () => ({
    kind: "made",
    webp: await sharp(bytes)
      .resize({ width: LONG_SIDE, height: LONG_SIDE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer(),
  }));
}

async function pictureIn([folder]: ReadonlyArray<string>): Promise<PictureRun> {
  const [name] = folder === undefined ? [] : await readdir(folder);

  return folder === undefined || name === undefined ? NO_PICTURE : shrunk(join(folder, name));
}

export async function takenPicture(
  codexHome: string,
  finished: () => Promise<boolean>,
): Promise<PictureRun> {
  const root = join(codexHome, "generated_images");

  await mkdir(root, { recursive: true });

  const before = new Set(await readdir(root));

  const added = async () =>
    (await readdir(root)).filter((name) => !before.has(name)).map((name) => join(root, name));

  return withCleanup(
    { event: "codex-pictures-not-removed", fields: {} },
    async () => ((await finished()) ? pictureIn(await added()) : NOT_RUN),
    async () => {
      const folders = await added();

      await Promise.all(folders.map((folder) => rm(folder, { recursive: true })));
    },
  );
}
