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

function storedEntries(text: string): ReadonlyMap<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text);

    return parsed instanceof Object ? new Map(Object.entries(parsed)) : null;
  } catch {
    return null;
  }
}

export function parseStored(text: string | null): Settings | null {
  const stored = text === null ? null : storedEntries(text);

  return stored === null
    ? null
    : build(
        (row) => row.options.find((option) => option.id === stored.get(row.key))?.id ?? row.default,
      );
}

export function readStored(text: string | null): Settings {
  return parseStored(text) ?? DEFAULTS;
}

export function serialize(settings: Settings): string {
  return JSON.stringify(settings);
}

export function choiceValues(key: SettingKey, id: string): Readonly<Record<string, string>> {
  const row = SETTINGS.find((candidate) => candidate.key === key);
  const option = row && optionOf(row, id);
  return option ? { ...option.writes, [key]: option.id } : {};
}

export function choose(settings: Settings, key: SettingKey, id: string): Settings {
  const values = choiceValues(key, id);
  return build((row) => values[row.key] ?? settings[row.key]);
}

export function resetLook(settings: Settings): Settings {
  return build((row) => (row.look ? row.default : settings[row.key]));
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
