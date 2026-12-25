import type { Look } from "../look/look.ts";

interface StyleParts {
  readonly filterDialog: boolean;
  readonly railLast: boolean;
  readonly peek: boolean;
  readonly indexPictures: boolean;
  readonly topicWall: boolean;
}

export function stylePartsOf({
  settings: { style, images },
  narrow,
  single,
  wide,
}: Pick<Look, "settings" | "narrow" | "single" | "wide">): StyleParts {
  return {
    filterDialog: wide || style === "gallery",
    railLast: style === "field" && !wide,
    peek: style === "gallery" && !single,
    indexPictures: images === "on",
    topicWall: style === "gallery" && !narrow,
  };
}
