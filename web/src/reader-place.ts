export type ReaderPlace = "pane" | "page" | "sheet";

export const BESIDE = "beside";

export const SIDE_COLUMN_BESIDE = `.rd-col[data-side="${BESIDE}"] > .rd-side`;

export function readerPlaceOf(): ReaderPlace {
  return "page";
}
