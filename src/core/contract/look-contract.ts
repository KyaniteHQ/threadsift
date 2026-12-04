import { z } from "zod";

import { SETTINGS, type Settings } from "../../../design/system/settings-table.ts";

export const SHARED_LOOK = SETTINGS.filter(
  (row) => row.key !== "size" && (row.look || row.key === "theme"),
);

export const LookValuesSchema = z
  .record(z.string(), z.string())
  .refine((values) =>
    Object.entries(values).every(([key, value]) =>
      SHARED_LOOK.some(
        (row) => row.key === key && row.options.some((option) => option.id === value),
      ),
    ),
  );

export const InitialLookSchema = LookValuesSchema.refine((values) =>
  SHARED_LOOK.every(({ key }) => Object.hasOwn(values, key)),
);

export function sharedLook(settings: Settings): Record<string, string> {
  return Object.fromEntries(SHARED_LOOK.map(({ key }) => [key, settings[key]]));
}
