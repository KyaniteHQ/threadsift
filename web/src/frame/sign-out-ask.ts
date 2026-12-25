import { useCallback, useEffect, useRef } from "react";

import { SIGN_OUT_LOSS } from "../base/access-text.ts";
import { plural } from "../base/plural.ts";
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
  const generation = useRef(0);

  useEffect(
    () => () => {
      generation.current += 1;
    },
    [],
  );

  const recount = useCallback(async (asked: UnsavedNotes): Promise<Recount> => {
    const mine = generation.current;
    const unsaved = await askAgain(asked);

    if (mine !== generation.current) return VOID;

    return unsaved === null ? CLEAR : { kind: "more", unsaved };
  }, []);

  const cancel = useCallback(() => {
    generation.current += 1;
  }, []);

  return { recount, cancel };
}

export function lossText(unsaved: UnsavedNotes): string {
  return unsaved === "unknown"
    ? SIGN_OUT_LOSS.unknown
    : plural(unsaved, SIGN_OUT_LOSS.one, SIGN_OUT_LOSS.many);
}
