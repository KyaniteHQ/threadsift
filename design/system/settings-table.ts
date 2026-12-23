import { LOOK_SETTINGS } from "../../src/core/contract/look-contract.ts";
import type { LookKey, LookSettings } from "../../src/core/contract/look-contract.ts";

interface Detail {
  readonly label: string;
  readonly followsDevice?: readonly [light: string, dark: string];
}

export interface Option<Id extends string = string> extends Detail {
  readonly id: Id;
}

interface Row<Key extends LookKey> {
  readonly key: Key;
  readonly label: string;
  readonly attribute: `data-${string}`;
  readonly onPage?: boolean;
  readonly look: boolean;
}

export interface SettingRow<Key extends LookKey = LookKey> extends Row<Key> {
  readonly default: LookSettings[Key];
  readonly options: readonly [Option<LookSettings[Key]>, ...Array<Option<LookSettings[Key]>>];
}

type Choices = {
  readonly [Key in LookKey]: {
    readonly default: LookSettings[Key];
    readonly options: readonly [LookSettings[Key], ...Array<LookSettings[Key]>];
  };
};

const CHOICES: Choices = LOOK_SETTINGS;

function setting<const Key extends LookKey>({
  options: details,
  ...row
}: Row<Key> & { readonly options: Readonly<Record<LookSettings[Key], Detail>> }): SettingRow<Key> {
  const { default: fallback, options: ids } = CHOICES[row.key];
  const optionOf = (id: LookSettings[Key]) => ({ id, ...details[id] });
  const [first, ...rest] = ids;
  return {
    ...row,
    default: fallback,
    options: [optionOf(first), ...rest.map((id) => optionOf(id))],
  };
}

export const LAYOUT = setting({
  key: "layout",
  onPage: true,
  label: "Layout",
  attribute: "data-layout",
  look: false,
  options: { list: { label: "List" }, grid: { label: "Grid" } },
});

export const SORT = setting({
  key: "sort",
  label: "Sort order",
  attribute: "data-sort",
  look: false,
  options: {
    "saved-newest": { label: "Newest saved" },
    "saved-oldest": { label: "Oldest saved" },
    "posted-newest": { label: "Newest posted" },
  },
});

export const STYLE = setting({
  key: "style",
  onPage: true,
  label: "Style",
  attribute: "data-style",
  look: true,
  options: {
    marker: { label: "Marker" },
    desk: { label: "Desk" },
    ink: { label: "Ink" },
    field: { label: "Field" },
    gallery: { label: "Gallery" },
    "reading-room": { label: "Reading room" },
  },
});

export const THEME = setting({
  key: "theme",
  onPage: true,
  label: "Theme",
  attribute: "data-theme",
  look: false,
  options: {
    light: { label: "Light" },
    dark: { label: "Dark" },
    sepia: { label: "Sepia" },
    system: { label: "System", followsDevice: ["light", "dark"] },
  },
});

export const LOOK_ROWS = [
  STYLE,
  THEME,
  setting({
    key: "size",
    label: "Text size",
    attribute: "data-size",
    look: true,
    options: { small: { label: "Small" }, medium: { label: "Medium" }, large: { label: "Large" } },
  }),
  setting({
    key: "width",
    label: "Text width",
    attribute: "data-width",
    look: true,
    options: { narrow: { label: "Narrow" }, medium: { label: "Medium" }, wide: { label: "Wide" } },
  }),
  setting({
    key: "images",
    label: "Card images",
    attribute: "data-images",
    look: true,
    options: { off: { label: "Off" }, on: { label: "On" } },
  }),
] as const;

export const SETTINGS = [LAYOUT, SORT, ...LOOK_ROWS] as const;

export type SettingKey = LookKey;

export type Settings = LookSettings;
