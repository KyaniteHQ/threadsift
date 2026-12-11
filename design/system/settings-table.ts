import { DEFAULT_SORT } from "../../src/core/contract/item-contract.ts";
import type { LookSettings } from "../../src/core/contract/look-contract.ts";

const FONTS = [
  { id: "library", label: "Schibsted Grotesk + Commit Mono" },
  { id: "broadsheet", label: "Schibsted Grotesk + Source Serif 4 + Commit Mono" },
  { id: "workbench", label: "Commit Mono + Schibsted Grotesk" },
  { id: "atkinson", label: "Atkinson Hyperlegible Next + Atkinson Hyperlegible Mono" },
] as const;

const ACCENTS = [
  { id: "cobalt", label: "Cobalt" },
  { id: "rust", label: "Rust" },
  { id: "moss", label: "Moss" },
  { id: "iris", label: "Iris" },
  { id: "teal", label: "Teal" },
] as const;

const OFF_ON = [
  { id: "off", label: "Off" },
  { id: "on", label: "On" },
] as const;

export interface Option {
  readonly id: string;
  readonly label: string;
  readonly writes?: {
    readonly font: (typeof FONTS)[number]["id"];
    readonly accent: (typeof ACCENTS)[number]["id"];
  };
  readonly followsDevice?: readonly [light: string, dark: string];
}

interface Setting {
  readonly key: string;
  readonly label: string;
  readonly attribute: `data-${string}`;
  readonly kind: "tiles" | "segments" | "select" | "swatches";
  readonly panel?: "omit" | "sample";
  readonly onPage?: boolean;
  readonly look: boolean;
  readonly default: string;
  readonly options: readonly [Option, ...Array<Option>];
}

function setting<const Row extends Setting>(
  row: Row & { readonly default: Row["options"][number]["id"] },
): Row {
  return row;
}

export const THEME = setting({
  key: "theme",
  onPage: true,
  label: "Theme",
  attribute: "data-theme",
  kind: "segments",
  look: false,
  default: "light",
  options: [
    { id: "light", label: "Light" },
    { id: "dark", label: "Dark" },
    { id: "sepia", label: "Sepia" },
    { id: "system", label: "System", followsDevice: ["light", "dark"] },
  ],
});

export const LAYOUT = setting({
  key: "layout",
  panel: "omit",
  onPage: true,
  label: "Layout",
  attribute: "data-layout",
  kind: "segments",
  look: false,
  default: "list",
  options: [
    { id: "list", label: "List" },
    { id: "grid", label: "Grid" },
  ],
});

export const SORT = setting({
  key: "sort",
  panel: "omit",
  label: "Sort order",
  attribute: "data-sort",
  kind: "select",
  look: false,
  default: DEFAULT_SORT,
  options: [
    { id: "saved-newest", label: "Newest saved" },
    { id: "saved-oldest", label: "Oldest saved" },
    { id: "posted-newest", label: "Newest posted" },
  ],
});

export const STYLE = setting({
  key: "style",
  panel: "sample",
  onPage: true,
  label: "Style",
  attribute: "data-style",
  kind: "tiles",
  look: true,
  default: "library",
  options: [
    { id: "library", label: "Library", writes: { font: "library", accent: "moss" } },
    { id: "broadsheet", label: "Broadsheet", writes: { font: "broadsheet", accent: "moss" } },
    { id: "workbench", label: "Workbench", writes: { font: "workbench", accent: "moss" } },
  ],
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
    default: "moss",
    options: ACCENTS,
  }),
  setting({
    key: "font",
    label: "Font",
    attribute: "data-font",
    kind: "select",
    look: true,
    default: "library",
    options: FONTS,
  }),
  setting({
    key: "size",
    label: "Text size",
    attribute: "data-size",
    kind: "segments",
    look: true,
    default: "medium",
    options: [
      { id: "small", label: "Small" },
      { id: "medium", label: "Medium" },
      { id: "large", label: "Large" },
    ],
  }),
  setting({
    key: "width",
    label: "Text width",
    attribute: "data-width",
    kind: "segments",
    look: true,
    default: "medium",
    options: [
      { id: "narrow", label: "Narrow" },
      { id: "medium", label: "Medium" },
      { id: "wide", label: "Wide" },
    ],
  }),
  setting({
    key: "hyphenation",
    label: "Hyphenation",
    attribute: "data-hyphenation",
    kind: "segments",
    look: true,
    default: "off",
    options: OFF_ON,
  }),
  setting({
    key: "justify",
    label: "Justification",
    attribute: "data-justify",
    kind: "segments",
    look: true,
    default: "off",
    options: OFF_ON,
  }),
  setting({
    key: "density",
    label: "Density",
    attribute: "data-density",
    kind: "segments",
    look: true,
    default: "compact",
    options: [
      { id: "compact", label: "Compact" },
      { id: "comfortable", label: "Comfortable" },
    ],
  }),
  setting({
    key: "images",
    label: "Card images",
    attribute: "data-images",
    kind: "segments",
    look: true,
    default: "on",
    options: [OFF_ON[1], OFF_ON[0]],
  }),
] as const;

export type SettingRow = (typeof SETTINGS)[number];

export type SettingKey = SettingRow["key"];

type RowOf<K extends SettingKey> = Extract<SettingRow, { readonly key: K }>;

type OptionId<K extends SettingKey> = RowOf<K>["options"][number]["id"];

type TableSettings = { [K in SettingKey]: OptionId<K> };
type Checked<Expected, Actual extends Expected> = Actual;
export type Settings = Readonly<
  Checked<LookSettings, TableSettings> & Checked<TableSettings, LookSettings>
>;
