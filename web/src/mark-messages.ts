import type { MarkTrouble } from "./marks.ts";
import { MESSAGES } from "./messages.ts";
import { reloadPage } from "./module-unavailable.ts";
import { OTHER_VERSION, markTroubleText } from "./reading-text.ts";

const KEY = "mark";

const RELOAD = { label: OTHER_VERSION.reload, run: reloadPage } as const;

export function closeMarkTrouble(): void {
  MESSAGES.close(KEY);
}

export function showMarkTrouble(trouble: MarkTrouble, title: string): void {
  MESSAGES.show(
    KEY,
    trouble === "no-route"
      ? { text: OTHER_VERSION.text, action: RELOAD }
      : { text: markTroubleText(trouble, title) },
  );
}
