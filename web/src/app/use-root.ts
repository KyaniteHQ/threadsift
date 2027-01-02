import { useRef } from "react";

import type { Settings } from "../../../design/system/settings-table.ts";
import { useSettings } from "../look/use-settings.ts";
import { useBands } from "./bands.ts";

export function useRoot(initial: Settings, database: string | null) {
  const ref = useRef<HTMLDivElement>(null);
  const bands = useBands(ref);
  const { attributes, ...look } = useSettings(initial, database !== null);
  const narrow = bands.includes("narrow");

  return {
    ref,
    attributes: {
      ...attributes,
      "data-bp": bands.join(" "),
    },
    narrow,
    single: bands.includes("single"),
    medium: bands.includes("medium"),
    wide: bands.includes("wide"),
    ...look,
  };
}
