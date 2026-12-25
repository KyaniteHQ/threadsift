import { readFileSync } from "node:fs";
import { join, posix } from "node:path";

import { z } from "zod";

import { REPOSITORY_ROOT } from "./bindings.ts";

export interface WebViolation {
  messageId: "webHigher" | "webSibling" | "webDoor";
  data: Record<string, string>;
}

export const WEB_ROOT = "web/src/";
const WEB_ENTRY = "web/src/main.tsx";
const WEB_FILE = /^web\/src\/([^/]+)\/[^/]+\.tsx?$/u;

const LayoutSchema = z
  .object({
    order: z.array(z.array(z.string().min(1)).min(1)).min(1),
    doors: z.record(z.string(), z.array(z.string().min(1)).min(1)),
  })
  .refine(({ order }) => new Set(order.flat()).size === order.flat().length, {
    error: "order lists a folder twice",
  })
  .refine(({ order, doors }) => Object.keys(doors).every((name) => order.flat().includes(name)), {
    error: "doors lists a folder that order does not",
  });

const { order, doors } = LayoutSchema.parse(
  JSON.parse(readFileSync(join(REPOSITORY_ROOT, "tools/web-layout.json"), "utf8")),
);

export const WEB_FOLDERS = order.flat();

export const WEB_DOORS = doors;

export function webFolderOf(path: string): string | null {
  const [, folder = ""] = WEB_FILE.exec(path) ?? [];

  return WEB_FOLDERS.includes(folder) ? folder : null;
}

export function isMisplacedInWeb(path: string): boolean {
  return (
    path.startsWith(WEB_ROOT) &&
    /\.tsx?$/u.test(path) &&
    path !== WEB_ENTRY &&
    webFolderOf(path) === null
  );
}

function rankOf(folder: string): number {
  return order.findIndex((level) => level.includes(folder));
}

function doorViolationOf(
  target: string,
  folder: string,
  data: Readonly<Record<string, string>>,
): WebViolation | null {
  const open = doors[folder];

  return open === undefined || open.includes(posix.basename(target))
    ? null
    : {
        messageId: "webDoor",
        data: { ...data, to: `${WEB_ROOT}${folder}`, doors: open.join(", ") },
      };
}

export function webViolationOf(importer: string, target: string): WebViolation | null {
  const from = webFolderOf(importer);

  if (from === null) return null;

  const data = { importer, target, from: `${WEB_ROOT}${from}` };

  if (target === WEB_ENTRY) return { messageId: "webHigher", data: { ...data, to: WEB_ROOT } };

  const to = webFolderOf(target);

  if (to === null || to === from) return null;

  if (rankOf(to) < rankOf(from)) return doorViolationOf(target, to, data);

  return {
    messageId: rankOf(to) === rankOf(from) ? "webSibling" : "webHigher",
    data: { ...data, to: `${WEB_ROOT}${to}` },
  };
}
