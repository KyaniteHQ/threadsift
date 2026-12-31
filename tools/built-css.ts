import { readFileSync } from "node:fs";
import { join } from "node:path";

import { REPOSITORY_ROOT } from "./repository.ts";

const STYLESHEET = /<link rel="stylesheet"[^>]*href="(\/assets\/index-[^"]+\.css)"/u;

export function builtCss(): string {
  const built = join(REPOSITORY_ROOT, "dist", "web");
  const address = STYLESHEET.exec(readFileSync(join(built, "index.html"), "utf8"))?.[1];

  if (address === undefined) throw new Error("dist/web/index.html links no stylesheet");

  return readFileSync(join(built, address), "utf8");
}
