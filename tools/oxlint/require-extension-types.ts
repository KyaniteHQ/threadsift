import { existsSync } from "node:fs";

export function requireExtensionTypes(): void {
  if (!existsSync(new URL("../../extension/.wxt/tsconfig.json", import.meta.url))) {
    throw new Error(
      "extension/.wxt is missing, so oxlint cannot resolve the extension's types and `--fix` would delete lint suppressions that are still needed. Run `pnpm --filter threadsift-extension exec wxt prepare`, which `pnpm install` runs as the extension's postinstall.",
    );
  }
}
