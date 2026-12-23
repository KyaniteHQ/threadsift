import type { Look } from "./use-root.ts";

interface StyleParts {
  readonly topicCovers: boolean;
  readonly filterDialog: boolean;
  readonly railLast: boolean;
  readonly newFirst: boolean;
  readonly peek: boolean;
  readonly indexPictures: boolean;
}

export function stylePartsOf({
  settings: { style, images },
  single,
  wide,
}: Pick<Look, "settings" | "single" | "wide">): StyleParts {
  return {
    topicCovers: style === "reading-room",
    filterDialog: wide || style === "gallery",
    railLast: style === "field" && !wide,
    newFirst: style === "ink" && !single,
    peek: style === "gallery" && !single,
    indexPictures: images === "on" && style !== "reading-room",
  };
}
