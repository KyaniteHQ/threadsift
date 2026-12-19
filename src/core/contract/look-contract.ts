import { z } from "zod";

import { DEFAULT_SORT, ITEM_SORTS } from "./item-contract.ts";

function setting<const Id extends string, const Kept extends "instance" | "browser">(
  kept: Kept,
  fallback: NoInfer<Id>,
  options: readonly [Id, ...Array<Id>],
) {
  return { kept, default: fallback, options };
}

export const LOOK_SETTINGS = {
  theme: setting("instance", "light", ["light", "dark", "sepia", "system"]),
  style: setting("instance", "library", ["library", "broadsheet", "workbench"]),
  font: setting("instance", "library", ["library", "broadsheet", "workbench", "atkinson"]),
  accent: setting("instance", "moss", ["cobalt", "rust", "moss", "iris", "teal"]),
  density: setting("instance", "compact", ["compact", "comfortable"]),
  images: setting("instance", "on", ["on", "off"]),
  width: setting("instance", "medium", ["narrow", "medium", "wide"]),
  justify: setting("instance", "off", ["off", "on"]),
  hyphenation: setting("instance", "off", ["off", "on"]),
  layout: setting("browser", "list", ["list", "grid"]),
  sort: setting("browser", DEFAULT_SORT, ITEM_SORTS),
  size: setting("browser", "medium", ["small", "medium", "large"]),
} as const;

type Declared = typeof LOOK_SETTINGS;

export type LookKey = keyof Declared;
export type LookSettings = { readonly [Key in LookKey]: Declared[Key]["options"][number] };

type SharedKey = {
  [Key in LookKey]: Declared[Key]["kept"] extends "instance" ? Key : never;
}[LookKey];

const sharedChoices = {
  theme: z.enum(LOOK_SETTINGS.theme.options),
  style: z.enum(LOOK_SETTINGS.style.options),
  font: z.enum(LOOK_SETTINGS.font.options),
  accent: z.enum(LOOK_SETTINGS.accent.options),
  density: z.enum(LOOK_SETTINGS.density.options),
  images: z.enum(LOOK_SETTINGS.images.options),
  width: z.enum(LOOK_SETTINGS.width.options),
  justify: z.enum(LOOK_SETTINGS.justify.options),
  hyphenation: z.enum(LOOK_SETTINGS.hyphenation.options),
} satisfies { readonly [Key in SharedKey]: z.ZodType<LookSettings[Key]> };

const instanceChoices = z.strictObject(sharedChoices);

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

export function storedLook(rows: Readonly<Pick<Map<string, string>, "get">>): LookValues {
  return Object.fromEntries(
    sharedKeys.flatMap((key) => {
      const stored = rows.get(key);
      if (stored === undefined) return [];
      const parsed = instanceChoices.shape[key].safeParse(stored);
      return [[key, parsed.success ? parsed.data : LOOK_SETTINGS[key].default] as const];
    }),
  );
}
