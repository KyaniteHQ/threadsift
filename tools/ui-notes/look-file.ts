import { readFileSync } from "node:fs";

import { LookValuesSchema, sharedKeys } from "../../src/core/contract/look-contract.ts";
import type { Instance } from "../readme-images/instance.ts";

export async function applyLook(instance: Instance, file: string | undefined): Promise<string> {
  if (file === undefined) return "No Look file: the default Look is in use.";

  const wanted = LookValuesSchema.parse(JSON.parse(readFileSync(file, "utf8")));

  await instance.send("PATCH", "/api/settings/look", wanted);

  const stored = LookValuesSchema.parse(await instance.send("GET", "/api/settings/look"));
  const kept = sharedKeys.filter((key) => wanted[key] !== undefined);
  const lost = kept.filter((key) => stored[key] !== wanted[key]);

  if (lost.length > 0) {
    throw new Error(`The Instance did not keep these Look values: ${lost.join(", ")}.`);
  }

  return `Look from ${file}: ${kept.join(", ")}.`;
}
