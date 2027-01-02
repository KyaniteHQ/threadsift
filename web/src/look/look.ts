import type { SettingKey, Settings } from "../../../design/system/settings-table.ts";
import type { SharedKey } from "../../../src/core/contract/look-contract.ts";

export interface Look {
  readonly ready: boolean;
  readonly narrow: boolean;
  readonly single: boolean;
  readonly medium: boolean;
  readonly wide: boolean;
  readonly settings: Settings;
  readonly unsaved: ReadonlyArray<SharedKey>;
  readonly themeNote: string | null;
  readonly pick: (key: SettingKey, id: string) => void;
  readonly reset: () => void;
}
