import { join } from "node:path";

import { bundle } from "lightningcss";

const ENTRY = join(import.meta.dirname, "..", "design", "system", "system.css");

export function systemCss(): string {
  return new TextDecoder().decode(bundle({ filename: ENTRY }).code);
}
