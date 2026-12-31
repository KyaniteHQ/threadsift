import { useCallback, useEffect, useRef, useState } from "react";

import type { Highlight, HighlightsView } from "../../../src/core/contract/highlight-contract.ts";
import { hasModifier } from "../base/routing.ts";
import { useLatest } from "../base/use-latest.ts";
import { MARK_SELECTOR, markIds } from "./highlight-ids.ts";
import { BODY_SELECTOR } from "./highlight-target.ts";
import { sameDraft, useSelectionDraft } from "./use-selection-draft.ts";
import type { KeepDraft } from "./use-selection-draft.ts";

export type Box =
  | { readonly kind: "marked"; readonly draft: KeepDraft; readonly keeping: boolean }
  | {
      readonly kind: "saved";
      readonly ids: ReadonlyArray<number>;
      readonly place: HTMLElement | Range;
      readonly editing: Highlight | null;
      readonly noteChanged: number | null;
    };

export type OpenBox = (ids: ReadonlyArray<number>, place: HTMLElement) => void;

function markOf({ target }: Readonly<Event>): HTMLElement | null {
  return target instanceof Element
    ? target.closest<HTMLElement>(`${BODY_SELECTOR} ${MARK_SELECTOR}`)
    : null;
}

function followsLink(event: MouseEvent, mark: Element): boolean {
  return (event.button !== 0 || hasModifier(event)) && mark.closest("a") !== null;
}

function useMarkPress(open: OpenBox): void {
  useEffect(() => {
    const watch = new AbortController();
    const { signal } = watch;

    const press = (event: Event, mark: HTMLElement): void => {
      event.preventDefault();
      open(markIds(mark), mark);
    };

    document.addEventListener(
      "click",
      (event) => {
        const mark = markOf(event);

        if (mark === null || followsLink(event, mark)) return;
        if (document.getSelection()?.isCollapsed ?? true) press(event, mark);
      },
      { signal },
    );
    document.addEventListener(
      "keydown",
      (event) => {
        const mark = markOf(event);

        if (mark !== event.target || mark === null) return;
        if (event.key === "Enter" && !hasModifier(event) && !event.repeat) press(event, mark);
      },
      { signal },
    );

    return () => {
      watch.abort();
    };
  }, [open]);
}

function afterSelection(was: Box | null, draft: KeepDraft | null): Box | null {
  if (was?.kind === "saved" ? was.editing !== null : was?.keeping === true) return was;
  if (draft === null) return was?.kind === "saved" ? was : null;
  if (was?.kind === "marked" && sameDraft(was.draft, draft)) return was;

  return { kind: "marked", draft, keeping: false };
}

export function useHighlightBox(revisions: HighlightsView["revisions"]) {
  const [box, hold] = useState<Box | null>(null);
  const unsaved = useRef<HTMLElement | null>(null);
  const shown = useLatest(box);

  useSelectionDraft(
    revisions,
    useCallback((draft) => {
      hold((was) => afterSelection(was, draft));
    }, []),
  );

  const open = useCallback<OpenBox>((ids, place) => {
    if (unsaved.current === null) {
      hold({ kind: "saved", ids, place, editing: null, noteChanged: null });
    } else unsaved.current.focus();
  }, []);

  const close = useCallback((): void => {
    hold(null);
  }, []);

  const settle = useCallback(
    (draft: KeepDraft, next: Box | null): boolean => {
      const { current } = shown;

      if (current?.kind !== "marked" || current.draft !== draft) return false;

      hold(next);

      return true;
    },
    [shown],
  );

  const stopRemoval = useCallback(
    (from: Box, id: number): boolean => {
      if (shown.current !== from || from.kind !== "saved") return false;

      hold({ ...from, noteChanged: id });

      return true;
    },
    [shown],
  );

  useMarkPress(open);

  return { box, hold, settle, stopRemoval, open, close, unsaved };
}

export type BoxState = ReturnType<typeof useHighlightBox>;
