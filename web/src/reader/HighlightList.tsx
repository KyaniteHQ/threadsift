import { memo, useCallback } from "react";
import type { MouseEvent } from "react";

import type { Highlight } from "../../../src/core/contract/highlight-contract.ts";
import { HIGHLIGHTS_TITLE, NOT_FOUND } from "../../../src/core/contract/reader-text.ts";
import { reloadPage } from "../base/module-unavailable.ts";
import { useGuard } from "../base/use-form.ts";
import { OwnerOnly } from "../data/database-context.ts";
import { AlertRegion } from "../frame/RetryRegions.tsx";
import { Icon } from "../kit/Icon.tsx";
import { QuoteText } from "../kit/QuoteText.tsx";
import { Tooltip } from "../kit/Tooltip.tsx";
import { LIST_KEY } from "./highlight-target.ts";
import { HighlightAction } from "./HighlightAction.tsx";
import { useHighlights } from "./highlights-context.ts";
import { NO_HIGHLIGHTS, REMOVE_GROUP, named } from "./reader-text.ts";
import { removeAndRefocus } from "./remove-and-refocus.ts";
import { exactSelector } from "./use-exact-quotes.ts";

function Entry({ highlight }: Readonly<{ highlight: Highlight }>) {
  const { remove, open, show, quoteLanguage, exactQuote } = useHighlights();
  const { guard } = useGuard();
  const { exact } = exactSelector(exactQuote, highlight);

  const showIt = useCallback((): void => {
    show(highlight);
  }, [show, highlight]);

  const removeIt = useCallback(
    (event: MouseEvent<HTMLButtonElement>): void => {
      const entry = event.currentTarget.closest("li");

      if (entry === null) return;

      const { id, note } = highlight;
      const viaKeyboard = event.detail === 0;
      const box = { kind: "remove", key: LIST_KEY, ids: [id], anchor: entry, viaKeyboard } as const;

      if (note.body !== null) {
        event.stopPropagation();
        open(box);

        return;
      }

      guard(() =>
        removeAndRefocus(entry, async () => (await remove(highlight, box)) === "removed"),
      );
    },
    [guard, remove, open, highlight],
  );

  return (
    <li className="hl-entry" data-highlight={highlight.id} tabIndex={-1}>
      {highlight.status === "attached" ? (
        <button type="button" className="hl-show" onClick={showIt}>
          <span className="hl-quote" dir="auto" lang={quoteLanguage(highlight)}>
            <QuoteText text={exact} />
          </span>
        </button>
      ) : (
        <>
          <p className="hl-quote" dir="auto" lang={quoteLanguage(highlight)}>
            <QuoteText text={exact} />
          </p>
          <p className="rd-note hl-gone">{NOT_FOUND}</p>
        </>
      )}
      <OwnerOnly>
        <Tooltip text={REMOVE_GROUP}>
          <button
            type="button"
            className="btn btn-plain btn-icon hl-remove"
            aria-label={named(REMOVE_GROUP, exact)}
            onClick={removeIt}
          >
            <Icon name="close" className="ic" />
          </button>
        </Tooltip>
      </OwnerOnly>
    </li>
  );
}

export const HighlightList = memo(function HighlightList({
  selectable,
}: Readonly<{ selectable: boolean }>) {
  const { items, failure } = useHighlights();

  return (
    <>
      {items.length === 0 && !selectable ? null : (
        <section className="rd-hl">
          <h2 tabIndex={-1} className="rd-h">
            {HIGHLIGHTS_TITLE}
          </h2>
          {items.length === 0 ? (
            <p className="hl-none">{NO_HIGHLIGHTS}</p>
          ) : (
            <ul role="list" className="hl-list">
              {items.map((highlight) => (
                <Entry key={highlight.id} highlight={highlight} />
              ))}
            </ul>
          )}
          <HighlightAction targetKey={LIST_KEY} />
        </section>
      )}
      <AlertRegion
        text={failure?.text ?? null}
        retry={failure?.reloads === true ? reloadPage : null}
      />
    </>
  );
});
