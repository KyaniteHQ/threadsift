import { SETTINGS } from "./access-text.ts";
import { BOT_SETUP_PATH, IMPORT_PATH, SETTINGS_PATH, settingPath } from "./address.ts";
import { IMPORT } from "./import-text.ts";
import { SETTING_TITLES } from "./settings-text.ts";
import { BOT_SETUP_NAME } from "./text.ts";

export interface OwnerEntry {
  readonly path: string;
  readonly label: string;
}

export const OWNER_ENTRIES: ReadonlyArray<OwnerEntry> = [
  { path: SETTINGS_PATH, label: SETTINGS.instanceSettings },
  { path: settingPath("tokens"), label: SETTING_TITLES.tokens },
  { path: settingPath("backup"), label: SETTING_TITLES.backup },
  { path: IMPORT_PATH, label: IMPORT.settingsLink },
  { path: BOT_SETUP_PATH, label: BOT_SETUP_NAME },
];
