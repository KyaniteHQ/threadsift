import type { MarkTrouble } from "./marks.ts";
import { MESSAGES } from "./messages.ts";
import { MARK_TROUBLE } from "./reading-text.ts";
import { showOtherVersion } from "./version-message.ts";

const KEY = "mark";

export function closeMarkTrouble(): void {
  MESSAGES.close(KEY);
}

export function showMarkTrouble(trouble: MarkTrouble, title: string): void {
  if (trouble === "no-route") showOtherVersion();
  else MESSAGES.show(KEY, { text: MARK_TROUBLE[trouble], title });
}
