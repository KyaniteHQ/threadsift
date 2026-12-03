export const GROUPS = ["Reading", "Overall look", "Items, tags and comments"] as const;

const FONTS = [
  { id: "library", label: "Schibsted Grotesk + Commit Mono" },
  { id: "broadsheet", label: "Schibsted Grotesk + Source Serif 4 + Commit Mono" },
  { id: "workbench", label: "Commit Mono + Schibsted Grotesk" },
] as const;

const ACCENTS = [
  { id: "cobalt", label: "Cobalt" },
  { id: "rust", label: "Rust" },
  { id: "moss", label: "Moss" },
  { id: "iris", label: "Iris" },
  { id: "teal", label: "Teal" },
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
  readonly kind: "segments" | "select" | "swatches";
  readonly group: (typeof GROUPS)[number] | null;
  readonly onPage?: boolean;
  readonly look: boolean;
  readonly default: string;
  readonly options: readonly [Option, ...Option[]];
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
  group: "Reading",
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
  onPage: true,
  label: "Layout",
  attribute: "data-layout",
  kind: "segments",
  group: null,
  look: false,
  default: "list",
  options: [
    { id: "list", label: "List" },
    { id: "grid", label: "Grid" },
  ],
});

export const STYLE = setting({
  key: "style",
  onPage: true,
  label: "Style",
  attribute: "data-style",
  kind: "select",
  group: "Overall look",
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
  THEME,
  setting({
    key: "font",
    label: "Font",
    attribute: "data-font",
    kind: "select",
    group: "Reading",
    look: true,
    default: "library",
    options: FONTS,
  }),
  setting({
    key: "size",
    label: "Text size",
    attribute: "data-size",
    kind: "segments",
    group: "Reading",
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
    group: "Reading",
    look: true,
    default: "medium",
    options: [
      { id: "narrow", label: "Narrow" },
      { id: "medium", label: "Medium" },
      { id: "wide", label: "Wide" },
    ],
  }),
  STYLE,
  setting({
    key: "accent",
    label: "Accent",
    attribute: "data-accent",
    kind: "swatches",
    group: "Overall look",
    look: true,
    default: "moss",
    options: ACCENTS,
  }),
  setting({
    key: "density",
    label: "Density",
    attribute: "data-density",
    kind: "segments",
    group: "Overall look",
    look: true,
    default: "compact",
    options: [
      { id: "compact", label: "Compact" },
      { id: "comfortable", label: "Comfortable" },
      { id: "roomy", label: "Roomy" },
    ],
  }),
  setting({
    key: "images",
    label: "Card images",
    attribute: "data-images",
    kind: "segments",
    group: "Items, tags and comments",
    look: true,
    default: "on",
    options: [
      { id: "on", label: "On" },
      { id: "off", label: "Off" },
    ],
  }),
  setting({
    key: "tags",
    label: "Tag style",
    attribute: "data-tags",
    kind: "segments",
    group: "Items, tags and comments",
    look: true,
    default: "dots",
    options: [
      { id: "chips", label: "Chips" },
      { id: "text", label: "Text" },
      { id: "dots", label: "Dots" },
    ],
  }),
  setting({
    key: "comments",
    label: "Comment style",
    attribute: "data-comments",
    kind: "segments",
    group: "Items, tags and comments",
    look: true,
    default: "lines",
    options: [
      { id: "lines", label: "Indented lines" },
      { id: "cards", label: "Cards" },
      { id: "rail", label: "Rail" },
    ],
  }),
  setting({
    key: "openAs",
    label: "Open items as",
    attribute: "data-open-as",
    kind: "segments",
    group: "Items, tags and comments",
    look: false,
    default: "page",
    options: [
      { id: "page", label: "Page" },
      { id: "sheet", label: "Sheet" },
    ],
  }),
] as const;

export type SettingRow = (typeof SETTINGS)[number];

export type SettingKey = SettingRow["key"];

type RowOf<K extends SettingKey> = Extract<SettingRow, { readonly key: K }>;

type OptionId<K extends SettingKey> = RowOf<K>["options"][number]["id"];

export type Settings = Readonly<{ [K in SettingKey]: OptionId<K> }>;
