import { z } from "zod";

import { ITEM_SORTS } from "./item-contract.ts";

const OFF_ON = z.enum(["off", "on"]);

const instanceChoices = z.strictObject({
  theme: z.enum(["light", "dark", "sepia", "system"]),
  style: z.enum(["library", "broadsheet", "workbench"]),
  font: z.enum(["library", "broadsheet", "workbench", "atkinson"]),
  accent: z.enum(["moss", "rust", "cobalt", "teal", "iris"]),
  density: z.enum(["compact", "comfortable"]),
  images: z.enum(["on", "off"]),
  width: z.enum(["medium", "narrow", "wide"]),
  justify: OFF_ON,
  hyphenation: OFF_ON,
});

const browserChoices = z.strictObject({
  layout: z.enum(["list", "grid"]),
  sort: z.enum(ITEM_SORTS),
  size: z.enum(["medium", "small", "large"]),
});

export type LookSettings = z.infer<typeof instanceChoices> & z.infer<typeof browserChoices>;
export const LookValuesSchema = instanceChoices.partial();
export type LookValues = Readonly<Partial<z.infer<typeof instanceChoices>>>;
export const LookRecord = z.record(z.string(), z.unknown());
export const sharedKeys = instanceChoices.keyof().options;

export function knownLook(values: Readonly<z.infer<typeof LookRecord>>): LookValues {
  return Object.fromEntries(
    sharedKeys.flatMap((key) => {
      const value = instanceChoices.shape[key].safeParse(values[key]);
      return value.success ? [[key, value.data] as const] : [];
    }),
  );
}

export function sharedLook(settings: Readonly<LookSettings>): LookValues {
  return knownLook(settings);
}

export function storedLook(rows: Readonly<Pick<Map<string, string>, "get">>): LookValues {
  return Object.fromEntries(
    sharedKeys.flatMap((key) => {
      const stored = rows.get(key);
      if (stored === undefined) return [];
      const choices = instanceChoices.shape[key];
      const parsed = choices.safeParse(stored);
      return [[key, parsed.success ? parsed.data : choices.options[0]] as const];
    }),
  );
}
