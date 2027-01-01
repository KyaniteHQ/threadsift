import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useId, useRef, useState } from "react";

import type { Tidying } from "../../../src/core/contract/tidying-contract.ts";
import { MESSAGES } from "../base/messages.ts";
import { useFocusOnMount, useGuard } from "../base/use-form.ts";
import { useLoadedDatabase, useVisitor } from "../data/database-context.ts";
import { UNDO_LABEL } from "../store/delete-text.ts";
import { useLibraryStore } from "../store/library-store.ts";
import { TIDYINGS } from "../store/queries.ts";
import { undoTidying } from "../store/tidying-api.ts";
import { dismissed } from "./dismissed.ts";
import { NOTICE_TEXT } from "./notice-text.ts";
import { NOT_CONFIRMED, TIDIED_CHANGES, tidiedText, undoneText } from "./tidied-text.ts";
import { TidiedChanges } from "./TidiedChanges.tsx";

const NOT_CONFIRMED_KEY = "tidying-undo-not-confirmed";
function Undone({ kept }: Readonly<{ kept: number }>) {
  const line = useRef<HTMLParagraphElement>(null);

  useFocusOnMount(line);

  return (
    <p ref={line} tabIndex={-1}>
      {undoneText(kept)}
    </p>
  );
}

function TidiedLine({
  tidying,
  undo,
  dismiss,
}: Readonly<{
  tidying: Tidying;
  undo: (id: number) => Promise<number | null>;
  dismiss: (tidying: Tidying) => Promise<boolean>;
}>) {
  const [undone, setUndone] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const { guard, busy } = useGuard();
  const id = useId();

  if (undone !== null) return <Undone kept={undone} />;

  const named = (action: string) => ({
    id: `${id}-${action}`,
    "aria-labelledby": `${id}-${action} ${id}-line`,
    className: "btn btn-quiet",
  });

  return (
    <>
      <p id={`${id}-line`}>{tidiedText(tidying)}</p>
      <div className="tidied-acts">
        <button
          type="button"
          {...named("changes")}
          aria-expanded={open}
          aria-controls={`${id}-list`}
          onClick={() => {
            setOpen((now) => !now);
          }}
        >
          {open ? TIDIED_CHANGES.hide : TIDIED_CHANGES.show}
        </button>
        <button
          type="button"
          {...named("undo")}
          aria-disabled={busy || undefined}
          onClick={() => {
            guard(async () => {
              setUndone(await undo(tidying.id));
            });
          }}
        >
          {UNDO_LABEL}
        </button>
        <button
          type="button"
          {...named("dismiss")}
          aria-disabled={busy || undefined}
          onClick={({ currentTarget }) => {
            const page = currentTarget.closest("main");

            guard(async () => {
              if (await dismiss(tidying)) page?.focus({ preventScroll: true });
            });
          }}
        >
          {NOTICE_TEXT.dismiss}
        </button>
      </div>
      <div id={`${id}-list`} className="tidied-changes" hidden={!open}>
        {open ? <TidiedChanges tidying={tidying} /> : null}
      </div>
    </>
  );
}

export function Tidied() {
  const database = useLoadedDatabase();
  const client = useQueryClient();
  const { items } = useLibraryStore();
  const { data: tidyings = [], refetch } = useQuery({ ...TIDYINGS, enabled: !useVisitor() });

  const undo = useCallback(
    async (id: number) => {
      const kept = await undoTidying(id, database).catch(() => null);

      if (kept === null) {
        MESSAGES.showLast(NOT_CONFIRMED_KEY, { text: NOT_CONFIRMED });
        void refetch();
      }

      items.reload();

      return kept;
    },
    [database, items, refetch],
  );

  const dismiss = useCallback(
    async ({ id, caller }: Tidying) => {
      const done = await dismissed({ notice: caller === null ? "tidied" : "corrected", at: id });

      if (done) {
        client.setQueryData(TIDYINGS.queryKey, (shown) => shown?.filter((each) => each.id !== id));
      }

      void refetch();

      return done;
    },
    [client, refetch],
  );

  return tidyings.map((tidying) => (
    <div key={tidying.id} className="tidied">
      <TidiedLine tidying={tidying} undo={undo} dismiss={dismiss} />
    </div>
  ));
}
