import { useRef } from "react";

import type { SettingKey, Settings } from "../../design/system/settings-table.ts";
import { useBands } from "./bands.ts";
import { readerPlaceOf } from "./reader-place.ts";
import type { ReaderPlace } from "./reader-place.ts";
import { useSettings } from "./use-settings.ts";
import type { FontPick } from "./use-settings.ts";

export interface Look {
  readonly ready: boolean;
  readonly phone: boolean;
  readonly narrow: boolean;
  readonly medium: boolean;
  readonly reader: ReaderPlace;
  readonly settings: Settings;
  readonly fontPick: FontPick;
  readonly themeNote: string | null;
  readonly pick: (key: SettingKey, id: string) => void;
  readonly reset: () => void;
}

export function useRoot(onLayoutChange: () => void, initial: Settings, database: string | null) {
  const ref = useRef<HTMLDivElement>(null);
  const bands = useBands(ref);
  const { attributes, ...look } = useSettings(onLayoutChange, initial, database);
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
    reader: readerPlaceOf(),
    ...look,
  };
}
