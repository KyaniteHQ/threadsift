import { SIGN_OUT_LOSS } from "./access-text.ts";
import { plural } from "./plural.ts";
import { countUnsavedNotes } from "./unsaved-notes.ts";
import type { UnsavedNotes } from "./unsaved-notes.ts";

export function shouldAsk(asked: UnsavedNotes, now: UnsavedNotes): boolean {
  return asked !== "unknown" && (now === "unknown" || now > asked);
}

export async function askAgain(asked: UnsavedNotes): Promise<UnsavedNotes | null> {
  const now = await countUnsavedNotes();

  return shouldAsk(asked, now) ? now : null;
}

export function lossText(unsaved: UnsavedNotes): string {
  return unsaved === "unknown"
    ? SIGN_OUT_LOSS.unknown
    : plural(unsaved, SIGN_OUT_LOSS.one, SIGN_OUT_LOSS.many);
}
