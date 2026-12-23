import { useRef } from "react";

import type { SettingKey, Settings } from "../../design/system/settings-table.ts";
import type { SharedKey } from "../../src/core/contract/look-contract.ts";
import { useBands } from "./bands.ts";
import { useSettings } from "./use-settings.ts";

export interface Look {
  readonly ready: boolean;
  readonly phone: boolean;
  readonly narrow: boolean;
  readonly medium: boolean;
  readonly wide: boolean;
  readonly settings: Settings;
  readonly unsaved: ReadonlyArray<SharedKey>;
  readonly themeNote: string | null;
  readonly pick: (key: SettingKey, id: string) => void;
  readonly reset: () => void;
}

export function useRoot(initial: Settings, database: string | null) {
  const ref = useRef<HTMLDivElement>(null);
  const bands = useBands(ref);
  const { attributes, ...look } = useSettings(initial, database !== null);
  const narrow = bands.includes("narrow");
  const medium = bands.includes("medium");

  return {
    ref,
    attributes: {
      ...attributes,
      "data-bp": bands.join(" "),
    },
    phone: bands.includes("phone"),
    narrow,
    medium,
    wide: bands.includes("wide"),
    ...look,
  };
}
