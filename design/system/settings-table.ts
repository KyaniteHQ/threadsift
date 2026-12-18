import { LOOK_SETTINGS } from "../../src/core/contract/look-contract.ts";
import type { LookKey, LookSettings } from "../../src/core/contract/look-contract.ts";

interface Writes {
  readonly font: LookSettings["font"];
  readonly accent: LookSettings["accent"];
}

interface Detail {
  readonly label: string;
  readonly writes?: Writes;
  readonly followsDevice?: readonly [light: string, dark: string];
}

export interface Option<Id extends string = string> extends Detail {
  readonly id: Id;
}

interface Row<Key extends LookKey> {
  readonly key: Key;
  readonly label: string;
  readonly attribute: `data-${string}`;
  readonly kind: "tiles" | "segments" | "select" | "swatches";
  readonly panel?: "omit" | "sample";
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

const OFF_ON = { off: { label: "Off" }, on: { label: "On" } };

export const THEME = setting({
  key: "theme",
  onPage: true,
  label: "Theme",
  attribute: "data-theme",
  kind: "segments",
  look: false,
  options: {
    light: { label: "Light" },
    dark: { label: "Dark" },
    sepia: { label: "Sepia" },
    system: { label: "System", followsDevice: ["light", "dark"] },
  },
});

export const LAYOUT = setting({
  key: "layout",
  panel: "omit",
  onPage: true,
  label: "Layout",
  attribute: "data-layout",
  kind: "segments",
  look: false,
  options: { list: { label: "List" }, grid: { label: "Grid" } },
});

export const SORT = setting({
  key: "sort",
  panel: "omit",
  label: "Sort order",
  attribute: "data-sort",
  kind: "select",
  look: false,
  options: {
    "saved-newest": { label: "Newest saved" },
    "saved-oldest": { label: "Oldest saved" },
    "posted-newest": { label: "Newest posted" },
  },
});

export const STYLE = setting({
  key: "style",
  panel: "sample",
  onPage: true,
  label: "Style",
  attribute: "data-style",
  kind: "tiles",
  look: true,
  options: {
    library: { label: "Library", writes: { font: "library", accent: "moss" } },
    broadsheet: { label: "Broadsheet", writes: { font: "broadsheet", accent: "moss" } },
    workbench: { label: "Workbench", writes: { font: "workbench", accent: "moss" } },
  },
});

export const SETTINGS = [
  LAYOUT,
  SORT,
  STYLE,
  THEME,
  setting({
    key: "accent",
    label: "Accent",
    attribute: "data-accent",
    kind: "swatches",
    look: true,
    options: {
      cobalt: { label: "Cobalt" },
      rust: { label: "Rust" },
      moss: { label: "Moss" },
      iris: { label: "Iris" },
      teal: { label: "Teal" },
    },
  }),
  setting({
    key: "font",
    label: "Font",
    attribute: "data-font",
    kind: "select",
    look: true,
    options: {
      library: { label: "Schibsted Grotesk + Commit Mono" },
      broadsheet: { label: "Schibsted Grotesk + Source Serif 4 + Commit Mono" },
      workbench: { label: "Commit Mono + Schibsted Grotesk" },
      atkinson: { label: "Atkinson Hyperlegible Next + Atkinson Hyperlegible Mono" },
    },
  }),
  setting({
    key: "size",
    label: "Text size",
    attribute: "data-size",
    kind: "segments",
    look: true,
    options: { small: { label: "Small" }, medium: { label: "Medium" }, large: { label: "Large" } },
  }),
  setting({
    key: "width",
    label: "Text width",
    attribute: "data-width",
    kind: "segments",
    look: true,
    options: { narrow: { label: "Narrow" }, medium: { label: "Medium" }, wide: { label: "Wide" } },
  }),
  setting({
    key: "hyphenation",
    label: "Hyphenation",
    attribute: "data-hyphenation",
    kind: "segments",
    look: true,
    options: OFF_ON,
  }),
  setting({
    key: "justify",
    label: "Justification",
    attribute: "data-justify",
    kind: "segments",
    look: true,
    options: OFF_ON,
  }),
  setting({
    key: "density",
    label: "Density",
    attribute: "data-density",
    kind: "segments",
    look: true,
    options: { compact: { label: "Compact" }, comfortable: { label: "Comfortable" } },
  }),
  setting({
    key: "images",
    label: "Card images",
    attribute: "data-images",
    kind: "segments",
    look: true,
    options: OFF_ON,
  }),
] as const;

export type SettingKey = LookKey;

export type Settings = LookSettings;
