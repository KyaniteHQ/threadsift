import { useQuery } from "@tanstack/react-query";
import { useCallback, useId, useRef, useState } from "react";

import type { Tidying } from "../../../src/core/contract/tidying-contract.ts";
import { MESSAGES } from "../base/messages.ts";
import { useFocusOnMount } from "../base/use-form.ts";
import { useLoadedDatabase, useVisitor } from "../data/database-context.ts";
import { NOTICE_LINE_CLASS } from "../frame/layout-class.ts";
import { TEXT_BUTTON_CLASS } from "../kit/button-class.ts";
import { UNDO_LABEL } from "../store/delete-text.ts";
import { useLibraryStore } from "../store/library-store.ts";
import { TIDYINGS } from "../store/queries.ts";
import { undoTidying } from "../store/tidying-api.ts";
import { NOT_CONFIRMED, tidiedText, undoneText } from "./tidied-text.ts";

const NOT_CONFIRMED_KEY = "tidying-undo-not-confirmed";

type Undoing = "ready" | "undoing" | Readonly<{ kept: number }>;

function Undone({ kept }: Readonly<{ kept: number }>) {
  const line = useRef<HTMLParagraphElement>(null);

  useFocusOnMount(line);

  return (
    <p ref={line} tabIndex={-1} className="text-body outline-none">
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
  const { what, how } = tidiedText(tidying);

  if (typeof undoing === "object") return <Undone kept={undoing.kept} />;

  const press = async () => {
    if (undoing === "undoing") return;

    setUndoing("undoing");

    const kept = await undo(tidying.id);

    setUndoing(kept === null ? "ready" : { kept });
  };

  return (
    <>
      <p id={`${id}-line`} className="text-body">
        {what}
        {how === null ? null : <span className="max-md:hidden">: {how}</span>}.
      </p>
      <button
        id={`${id}-undo`}
        aria-labelledby={`${id}-undo ${id}-line`}
        type="button"
        className={TEXT_BUTTON_CLASS}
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

export function Tidied({ hidden }: Readonly<{ hidden: boolean }>) {
  const database = useLoadedDatabase();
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

  return tidyings.map((tidying) => (
    <div key={tidying.id} className={hidden ? "hidden" : NOTICE_LINE_CLASS}>
      <TidiedLine tidying={tidying} undo={undo} />
    </div>
  ));
}
