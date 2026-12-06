import { SETTINGS } from "./access-text.ts";
import { BOT_SETUP_TEXT } from "./bot-setup-text.ts";
import { EXPORT_TEXT } from "./export-text.ts";
import { IMPORT } from "./import-text.ts";
import {
  BACKUP_SETTINGS_PATH,
  BOT_SETUP_PATH,
  IMPORT_PATH,
  SETTINGS_PATH,
  TOKENS_SETTINGS_PATH,
} from "./routing.ts";

export interface OwnerEntry {
  readonly path: string;
  readonly label: string;
}

export const OWNER_ENTRIES: readonly OwnerEntry[] = [
  { path: SETTINGS_PATH, label: SETTINGS.instanceSettings },
  { path: TOKENS_SETTINGS_PATH, label: SETTINGS.tokensTitle },
  { path: BACKUP_SETTINGS_PATH, label: EXPORT_TEXT.sectionTitle },
  { path: IMPORT_PATH, label: IMPORT.settingsLink },
  { path: BOT_SETUP_PATH, label: BOT_SETUP_TEXT.menuEntry },
];
