import { readFileSync } from "node:fs";
import { join } from "node:path";

export const PICTURES = [
  "ups",
  "restore",
  "keyboard",
  "vacuum",
  "margins",
  "versions",
  "log",
] as const;

export type PictureName = (typeof PICTURES)[number];

export function picture(name: PictureName): string {
  const bytes = readFileSync(join(import.meta.dirname, "pictures", `${name}.jpg`));

  return `data:image/jpeg;base64,${bytes.toString("base64")}`;
}
