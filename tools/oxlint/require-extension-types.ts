import { readFileSync } from "node:fs";

import { z } from "zod";

const GeneratedTsconfig = z.looseObject({
  compilerOptions: z.looseObject({ noEmit: z.literal(true) }),
});

function isUsable(path: URL): boolean {
  try {
    return GeneratedTsconfig.safeParse(JSON.parse(readFileSync(path, "utf8"))).success;
  } catch {
    return false;
  }
}

export function requireExtensionTypes(): void {
  if (!isUsable(new URL("../../extension/.wxt/tsconfig.json", import.meta.url))) {
    throw new Error(
      "The tsconfig that `wxt prepare` writes into the extension's .wxt folder is missing or unusable, so oxlint cannot load the extension's project and `--fix` would delete lint suppressions that are still needed. Run `pnpm --filter threadsift-extension exec wxt prepare`, which `pnpm install` runs as the extension's postinstall.",
    );
  }
}
