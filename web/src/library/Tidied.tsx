import { useCallback, useId, useRef, useState } from "react";

import type { Tidying } from "../../../src/core/contract/tidying-contract.ts";
import { MESSAGES } from "../base/messages.ts";
import { useFocusOnMount } from "../base/use-form.ts";
import { useLoadedDatabase } from "../data/database-context.ts";
import { UNDO_LABEL } from "../store/delete-text.ts";
import { fetchTidyings, undoTidying } from "../store/tidying-api.ts";
import { NOT_CONFIRMED, tidiedText, undoneText } from "./tidied-text.ts";
import { useOwnerRead } from "./use-owner-read.ts";

const NOT_CONFIRMED_KEY = "tidying-undo-not-confirmed";

type Undoing = "ready" | "undoing" | Readonly<{ kept: number }>;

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
}: Readonly<{ tidying: Tidying; undo: (id: number) => Promise<number | null> }>) {
  const [undoing, setUndoing] = useState<Undoing>("ready");
  const id = useId();

  if (typeof undoing === "object") return <Undone kept={undoing.kept} />;

  const press = async () => {
    if (undoing === "undoing") return;

    setUndoing("undoing");

    const kept = await undo(tidying.id);

    setUndoing(kept === null ? "ready" : { kept });
  };

  return (
    <>
      <p id={`${id}-line`}>{tidiedText(tidying)}</p>
      <button
        id={`${id}-undo`}
        aria-labelledby={`${id}-undo ${id}-line`}
        type="button"
        className="btn btn-quiet"
        aria-disabled={undoing === "undoing" || undefined}
        onClick={() => {
          void press();
        }}
      >
        {UNDO_LABEL}
      </button>
    </>
  );
}

export function Tidied({ reloadList }: Readonly<{ reloadList: () => void }>) {
  const database = useLoadedDatabase();
  const [tidyings, setTidyings] = useState<ReadonlyArray<Tidying>>([]);

  const show = useCallback((found: ReadonlyArray<Tidying> | "failed") => {
    if (found !== "failed") setTidyings(found);
  }, []);

  const { reload } = useOwnerRead(fetchTidyings, show);

  const undo = useCallback(
    async (id: number) => {
      const kept = await undoTidying(id, database).catch(() => null);

      if (kept === null) {
        MESSAGES.showLast(NOT_CONFIRMED_KEY, { text: NOT_CONFIRMED });
        reload();
      }

      reloadList();

      return kept;
    },
    [database, reload, reloadList],
  );

  return tidyings.map((tidying) => (
    <div key={tidying.id} className="tidied">
      <TidiedLine tidying={tidying} undo={undo} />
    </div>
  ));
}
