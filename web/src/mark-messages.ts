import type { MarkTrouble } from "./marks.ts";
import { MESSAGES } from "./messages.ts";
import { markTroubleText } from "./reading-text.ts";
import { showOtherVersion } from "./version-message.ts";

const KEY = "mark";

export function closeMarkTrouble(): void {
  MESSAGES.close(KEY);
}

export function showMarkTrouble(trouble: MarkTrouble, title: string): void {
  if (trouble === "no-route") showOtherVersion();
  else MESSAGES.show(KEY, { text: markTroubleText(trouble, title) });
}
