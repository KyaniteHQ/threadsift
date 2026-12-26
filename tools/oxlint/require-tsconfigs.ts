import { readFileSync } from "node:fs";

import { z } from "zod";

const GeneratedTsconfig = z.looseObject({
  compilerOptions: z.looseObject({ noEmit: z.literal(true) }),
});

function textOf(path: string): string {
  return readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
}

function isGenerated(path: string): boolean {
  try {
    return GeneratedTsconfig.safeParse(JSON.parse(textOf(path))).success;
  } catch {
    return false;
  }
}

function requireJson(path: string): void {
  try {
    JSON.parse(textOf(path));
  } catch (error) {
    throw new Error(
      `${path} is not plain JSON, so oxlint would check with default compiler settings and \`--fix\` would rewrite valid code. Repair it first; comments and trailing commas are refused too. ${String(error)}`,
      { cause: error },
    );
  }
}

export function requireTsconfigs(): void {
  requireJson("tsconfig.json");
  requireJson("extension/tsconfig.json");

  if (!isGenerated("extension/.wxt/tsconfig.json")) {
    throw new Error(
      "The tsconfig that `wxt prepare` writes into the extension's .wxt folder is missing or unusable, so oxlint cannot load the extension's project and `--fix` would delete lint suppressions that are still needed. Run `pnpm --filter threadsift-extension exec wxt prepare`, which `pnpm install` runs as the extension's postinstall.",
    );
  }
}
