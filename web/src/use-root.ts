import { useCallback, useRef, useState } from "react";

import type { SettingKey, Settings } from "../../design/system/settings-table.ts";
import type { SharedKey } from "../../src/core/contract/look-contract.ts";
import { useBands } from "./bands.ts";
import { readerPlaceOf } from "./reader-place.ts";
import type { ReaderPlace } from "./reader-place.ts";
import { useSettings } from "./use-settings.ts";

export interface Look {
  readonly ready: boolean;
  readonly phone: boolean;
  readonly narrow: boolean;
  readonly medium: boolean;
  readonly expand: () => void;
  readonly reader: ReaderPlace;
  readonly settings: Settings;
  readonly unsaved: ReadonlyArray<SharedKey>;
  readonly themeNote: string | null;
  readonly pick: (key: SettingKey, id: string) => void;
  readonly reset: () => void;
}

export function useRoot(
  onLayoutChange: () => void,
  initial: Settings,
  path: string,
  database: string | null,
) {
  const ref = useRef<HTMLDivElement>(null);
  const bands = useBands(ref);
  const { attributes, ...look } = useSettings(onLayoutChange, initial, database !== null);
  const narrow = bands.includes("narrow");
  const medium = bands.includes("medium");

  const [expanded, setExpanded] = useState<string | null>(null);
  if (expanded !== null && expanded !== path) setExpanded(null);
  const expand = useCallback(() => {
    setExpanded(path);
  }, [path]);

  return {
    ref,
    attributes: {
      ...attributes,
      "data-bp": bands.join(" "),
    },
    phone: bands.includes("phone"),
    narrow,
    medium,
    expand,
    reader: readerPlaceOf({
      settings: look.settings,
      narrow,
      gridAsPage: expanded === path || medium,
    }),
    ...look,
  };
}
