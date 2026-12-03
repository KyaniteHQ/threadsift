import type { Settings } from "../../design/system/settings-table.ts";

export type ReaderPlace = "pane" | "page" | "sheet";

export const BESIDE = "beside";

export const SIDE_COLUMN_BESIDE = `.rd-col[data-side="${BESIDE}"] > .rd-side`;

export function readerPlaceOf({
  settings,
  narrow,
  gridAsPage,
}: Readonly<{
  settings: Settings;
  narrow: boolean;
  gridAsPage: boolean;
}>): ReaderPlace {
  if (narrow) return "page";

  switch (settings.layout) {
    case "list":
      return "pane";
    case "grid":
      return gridAsPage ? "page" : "sheet";
    default: {
      const exhaustive: never = settings.layout;

      return exhaustive;
    }
  }
}
