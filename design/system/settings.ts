import { SETTINGS } from "./settings-table.ts";
import type { Option, SettingKey, SettingRow, Settings } from "./settings-table.ts";

export const PAGE_SETTINGS = SETTINGS.filter((row) => "onPage" in row && row.onPage);

export const DARK_SCHEME = "(prefers-color-scheme: dark)";

function optionOf(row: SettingRow, id: string | undefined): Option | undefined {
  return row.options.find((option) => option.id === id);
}

function isSettings(values: Readonly<Record<string, string>>): values is Settings {
  return SETTINGS.every((row) => optionOf(row, values[row.key]) !== undefined);
}

function build(valueOf: (row: SettingRow) => string): Settings {
  const values = Object.fromEntries(SETTINGS.map((row) => [row.key, valueOf(row)]));

  if (!isSettings(values)) {
    throw new Error("the settings table built a value that is not one of its row's option ids");
  }

  return values;
}

export const DEFAULTS = build((row) => row.default);

export const STORAGE_KEY = "threadsift.settings";

function storedEntries(text: string | null): ReadonlyMap<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(text ?? "null");

    return new Map(parsed instanceof Object ? Object.entries(parsed) : []);
  } catch {
    return new Map();
  }
}

function withKnown(
  settings: Settings,
  values: Readonly<Pick<ReadonlyMap<string, unknown>, "get">>,
): Settings {
  return build(
    (row) => row.options.find(({ id }) => id === values.get(row.key))?.id ?? settings[row.key],
  );
}

export function parseStored(text: string | null, shown: Settings = DEFAULTS): Settings {
  return withKnown(shown, storedEntries(text));
}

export function serialize(settings: Settings): string {
  return JSON.stringify(settings);
}

export function withChoices(settings: Settings, values: Readonly<Partial<Settings>>): Settings {
  return withKnown(settings, new Map(Object.entries(values)));
}

export function choose(settings: Settings, key: SettingKey, id: string): Settings {
  return withKnown(settings, new Map([[key, id]]));
}

function resolved(row: SettingRow, id: string, deviceIsDark: boolean): string {
  const follows = optionOf(row, id)?.followsDevice;

  if (follows === undefined) {
    return id;
  }

  return deviceIsDark ? follows[1] : follows[0];
}

export function rootAttributes(
  settings: Settings,
  deviceIsDark: boolean,
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    SETTINGS.map((row) => [row.attribute, resolved(row, settings[row.key], deviceIsDark)]),
  );
}

export function followsDevice(row: SettingRow, id: string): boolean {
  return optionOf(row, id)?.followsDevice !== undefined;
}
