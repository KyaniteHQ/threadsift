import { useCallback } from "react";

import { SIGN_OUT_LOSS } from "../base/access-text.ts";
import { plural } from "../base/plural.ts";
import { useTicket } from "../base/use-ticket.ts";
import { countUnsavedNotes } from "../data/unsaved-notes.ts";
import type { UnsavedNotes } from "../data/unsaved-notes.ts";

export function shouldAsk(asked: UnsavedNotes, now: UnsavedNotes): boolean {
  return asked !== "unknown" && (now === "unknown" || now > asked);
}

export async function askAgain(asked: UnsavedNotes): Promise<UnsavedNotes | null> {
  const now = await countUnsavedNotes();

  return shouldAsk(asked, now) ? now : null;
}

export type Recount =
  | Readonly<{ kind: "void" }>
  | Readonly<{ kind: "clear" }>
  | Readonly<{ kind: "more"; unsaved: UnsavedNotes }>;

const VOID: Recount = { kind: "void" };

const CLEAR: Recount = { kind: "clear" };

export function useRecount() {
  const ticket = useTicket();

  const recount = useCallback(
    async (asked: UnsavedNotes): Promise<Recount> => {
      const mine = ticket.current();
      const unsaved = await askAgain(asked);

      if (mine.aborted) return VOID;

      return unsaved === null ? CLEAR : { kind: "more", unsaved };
    },
    [ticket],
  );

  const cancel = useCallback(() => {
    ticket.take();
  }, [ticket]);

  return { recount, cancel };
}

export function lossText(unsaved: UnsavedNotes): string {
  return unsaved === "unknown"
    ? SIGN_OUT_LOSS.unknown
    : plural(unsaved, SIGN_OUT_LOSS.one, SIGN_OUT_LOSS.many);
}
