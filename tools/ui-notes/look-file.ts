import { readFileSync } from "node:fs";

import type { z } from "zod";

import { LookValuesSchema, sharedKeys } from "../../src/core/contract/look-contract.ts";
import type { Instance } from "../sample-instance/instance.ts";

export interface LookFile {
  readonly file: string;
  readonly wanted: z.infer<typeof LookValuesSchema>;
}

export function readLook(file: string | undefined): LookFile | undefined {
  if (file === undefined) return undefined;

  return { file, wanted: LookValuesSchema.parse(JSON.parse(readFileSync(file, "utf8"))) };
}

export async function applyLook(
  instance: Instance,
  look: Readonly<LookFile> | undefined,
): Promise<string> {
  if (look === undefined) return "No Look file: the default Look is in use.";

  const { file, wanted } = look;

  await instance.send("PATCH", "/api/settings/look", wanted);

  const stored = LookValuesSchema.parse(await instance.send("GET", "/api/settings/look"));
  const kept = sharedKeys.filter((key) => wanted[key] !== undefined);
  const lost = kept.filter((key) => stored[key] !== wanted[key]);

  if (lost.length > 0) {
    throw new Error(`The Instance did not keep these Look values: ${lost.join(", ")}.`);
  }

  return `Look from ${file}: ${kept.join(", ")}.`;
}
