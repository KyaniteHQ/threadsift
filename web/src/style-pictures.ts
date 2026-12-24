import type { STYLE } from "../../design/system/settings-table.ts";
import desk from "./style-pictures/desk.webp";
import field from "./style-pictures/field.webp";
import gallery from "./style-pictures/gallery.webp";
import ink from "./style-pictures/ink.webp";
import marker from "./style-pictures/marker.webp";
import readingRoom from "./style-pictures/reading-room.webp";

export const STYLE_PICTURES = {
  marker,
  desk,
  ink,
  field,
  gallery,
  "reading-room": readingRoom,
} as const satisfies Record<(typeof STYLE.options)[number]["id"], string>;
