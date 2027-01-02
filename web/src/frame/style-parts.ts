import type { Look } from "../look/look.ts";

interface StyleParts {
  readonly filterDialog: boolean;
  readonly railLast: boolean;
  readonly peek: boolean;
  readonly pictureFirst: boolean;
}

export function stylePartsOf({
  settings: { style },
  single,
  wide,
}: Pick<Look, "settings" | "single" | "wide">): StyleParts {
  return {
    filterDialog: wide || style === "gallery",
    railLast: style === "field" && !wide,
    peek: style === "gallery" && !single,
    pictureFirst: style === "gallery" || style === "desk" || single,
  };
}
