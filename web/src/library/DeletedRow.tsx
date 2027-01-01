import { useCallback, useId, useLayoutEffect, useRef } from "react";
import type { ComponentProps } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { languageOf } from "../base/language.ts";
import { itemNameOf } from "../data/item-text.ts";
import { ItemArt } from "../frame/ItemArt.tsx";
import { DELETING_LABEL, UNDO_LABEL } from "../store/delete-text.ts";
import { undoDeletion } from "../store/deletion-messages.ts";
import { focusLinkNear } from "../store/item-focus.ts";
import { useLibraryStore } from "../store/library-store.ts";
import { RowMeta } from "./ItemRowLines.tsx";
import { rowIds } from "./ItemRowParts.tsx";

export function DeletedRow({
  item,
  sort,
  now,
  cardImages,
}: Pick<ComponentProps<typeof RowMeta>, "item" | "sort" | "now"> &
  Readonly<{ item: Item; cardImages: boolean }>) {
  const { deletions } = useLibraryStore();
  const row = useRef<HTMLElement>(null);
  const ids = rowIds(useId());

  const undo = useCallback(() => {
    undoDeletion(deletions, item.id);
  }, [deletions, item.id]);

  useLayoutEffect(() => {
    const left = row.current;

    return () => {
      if (left?.contains(document.activeElement) === true) focusLinkNear(left);
    };
  }, []);

  return (
    <article
      ref={row}
      className="it it-opened it-deleted"
      data-topic={item.digestTopicColor ?? "none"}
    >
      <h3 dir="auto" lang={languageOf(item.digestLanguage)} id={ids.title} className="it-title">
        <span className="it-name">{itemNameOf(item)}</span>
      </h3>
      <RowMeta item={item} sort={sort} now={now} id={ids.meta} />
      <div className="it-note">
        <p>{DELETING_LABEL}</p>
        <button
          type="button"
          id={ids.retry}
          className="btn btn-quiet"
          aria-labelledby={`${ids.retry} ${ids.title}`}
          onClick={undo}
        >
          {UNDO_LABEL}
        </button>
      </div>
      {cardImages ? <ItemArt item={item} eager={false} /> : null}
    </article>
  );
}
