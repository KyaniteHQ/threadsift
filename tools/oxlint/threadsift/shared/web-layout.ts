import { readFileSync } from "node:fs";
import { join } from "node:path";

import { z } from "zod";

import { REPOSITORY_ROOT } from "./bindings.ts";

export interface WebViolation {
  messageId: "webHigher" | "webSibling";
  data: Record<string, string>;
}

export const WEB_ROOT = "web/src/";
const WEB_ENTRY = "web/src/main.tsx";
const WEB_FILE = /^web\/src\/([^/]+)\/[^/]+\.tsx?$/u;

const LayoutSchema = z
  .object({ order: z.array(z.array(z.string().min(1)).min(1)).min(1) })
  .refine(({ order }) => new Set(order.flat()).size === order.flat().length, {
    error: "order lists a folder twice",
  });

const { order } = LayoutSchema.parse(
  JSON.parse(readFileSync(join(REPOSITORY_ROOT, "tools/web-layout.json"), "utf8")),
);

export const WEB_FOLDERS = order.flat();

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

export function webViolationOf(importer: string, target: string): WebViolation | null {
  const from = webFolderOf(importer);

  if (from === null) return null;

  const data = { importer, target, from: `${WEB_ROOT}${from}` };

  if (target === WEB_ENTRY) return { messageId: "webHigher", data: { ...data, to: WEB_ROOT } };

  const to = webFolderOf(target);

  if (to === null || to === from || rankOf(to) < rankOf(from)) return null;

  return {
    messageId: rankOf(to) === rankOf(from) ? "webSibling" : "webHigher",
    data: { ...data, to: `${WEB_ROOT}${to}` },
  };
}
