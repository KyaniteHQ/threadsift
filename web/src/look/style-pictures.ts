import type { STYLE } from "../../../design/system/settings-table.ts";
import desk from "./style-pictures/desk.webp";
import field from "./style-pictures/field.webp";
import gallery from "./style-pictures/gallery.webp";
import marker from "./style-pictures/marker.webp";

export const STYLE_PICTURES = {
  marker,
  desk,
  field,
  gallery,
} as const satisfies Record<(typeof STYLE.options)[number]["id"], string>;
