import { useCallback, useRef, useState } from "react";

import type { Tidying } from "../../../src/core/contract/tidying-contract.ts";
import { MESSAGES } from "../base/messages.ts";
import { useFocusOnMount } from "../base/use-form.ts";
import { useLoadedDatabase } from "../data/database-context.ts";
import { UNDO_LABEL } from "../store/delete-text.ts";
import { fetchTidying, undoTidying } from "../store/tidying-api.ts";
import { NOT_CONFIRMED, tidiedText, undoneText } from "./tidied-text.ts";
import { useOwnerRead } from "./use-owner-read.ts";

const NOT_CONFIRMED_KEY = "tidying-undo-not-confirmed";

type Shown =
  | { readonly kind: "tidying"; readonly tidying: Tidying; readonly undoing: boolean }
  | { readonly kind: "undone"; readonly kept: number }
  | null;

function useTidying(reloadList: () => void) {
  const database = useLoadedDatabase();
  const [shown, setShown] = useState<Shown>(null);

  const show = useCallback((found: Tidying | "failed" | null) => {
    if (found !== "failed") {
      setShown(found && { kind: "tidying", tidying: found, undoing: false });
    }
  }, []);

  const { reload, ticket } = useOwnerRead(fetchTidying, show);

  const undo = useCallback(
    async (tidying: Tidying) => {
      const signal = ticket.take();

      setShown({ kind: "tidying", tidying, undoing: true });

      try {
        const kept = await undoTidying(tidying.id, database);

        if (signal.aborted) reload();
        else setShown({ kind: "undone", kept });
      } catch {
        MESSAGES.showLast(NOT_CONFIRMED_KEY, { text: NOT_CONFIRMED });
        show(tidying);
        reload();
      }

      reloadList();
    },
    [database, reload, reloadList, show, ticket],
  );

  return { shown, undo };
}

function Undone({ kept }: Readonly<{ kept: number }>) {
  const line = useRef<HTMLParagraphElement>(null);

  useFocusOnMount(line);

  return (
    <p ref={line} tabIndex={-1}>
      {undoneText(kept)}
    </p>
  );
}

export function Tidied({ reloadList }: Readonly<{ reloadList: () => void }>) {
  const { shown, undo } = useTidying(reloadList);

  if (shown === null) return null;

  return (
    <div className="tidied">
      {shown.kind === "undone" ? (
        <Undone kept={shown.kept} />
      ) : (
        <>
          <p>{tidiedText(shown.tidying)}</p>
          <button
            type="button"
            className="btn btn-quiet"
            aria-disabled={shown.undoing || undefined}
            onClick={() => {
              if (!shown.undoing) void undo(shown.tidying);
            }}
          >
            {UNDO_LABEL}
          </button>
        </>
      )}
    </div>
  );
}
