import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { HighlightsView } from "../../../src/core/contract/highlight-contract.ts";
import { hasModifier } from "../base/routing.ts";
import { useLatest } from "../base/use-latest.ts";
import { markIds } from "./highlight-ids.ts";
import { BODY_SELECTOR, keyOf } from "./highlight-target.ts";
import type { NotePanel, Panel, RemovePanel } from "./highlights-context.ts";
import { useSelectionDraft } from "./use-selection-draft.ts";
import type { KeepDraft } from "./use-selection-draft.ts";

function markOf(event: MouseEvent | KeyboardEvent): HTMLElement | null {
  const target = event.target instanceof Element ? event.target : null;

  return target?.closest<HTMLElement>(`${BODY_SELECTOR} mark[data-highlights]`) ?? null;
}

function removePanelOf(
  event: MouseEvent | KeyboardEvent,
  viaKeyboard: boolean,
): RemovePanel | null {
  const mark = markOf(event);
  const ids = mark === null ? [] : markIds(mark);
  const key = mark?.closest<HTMLElement>(BODY_SELECTOR)?.dataset["target"];

  return mark === null || key === undefined || !ids.every((id) => Number.isInteger(id))
    ? null
    : { kind: "remove", key, ids, anchor: mark, viaKeyboard };
}

function followsLink(event: MouseEvent, mark: Element): boolean {
  const modified = event.button !== 0 || hasModifier(event);

  return modified && mark.closest("a") !== null;
}

function isInBox(event: MouseEvent): boolean {
  return event.composedPath().some((node) => node instanceof Element && node.matches(".hl-pop"));
}

function useMarkPanel(
  open: (panel: RemovePanel) => void,
  leave: (event: MouseEvent) => void,
): void {
  useEffect(() => {
    const onClick = (event: MouseEvent): void => {
      const next = removePanelOf(event, false);

      if (next === null || followsLink(event, next.anchor)) {
        leave(event);
      } else if (document.getSelection()?.isCollapsed ?? true) {
        event.preventDefault();
        open(next);
      }
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      const next =
        event.key === "Enter" && !hasModifier(event) && !event.repeat
          ? removePanelOf(event, true)
          : null;

      if (next !== null && event.target === next.anchor) {
        event.preventDefault();
        open(next);
      }
    };

    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, leave]);
}

function useClicked() {
  const [clicked, setClicked] = useState<RemovePanel | NotePanel | null>(null);
  const unsaved = useRef<HTMLElement | null>(null);
  const openedBy = useRef<Event | null>(null);

  const open = useCallback((next: Readonly<RemovePanel | NotePanel>, press?: Event): void => {
    openedBy.current = press ?? null;

    if (unsaved.current === null) setClicked(next);
    else unsaved.current.focus();
  }, []);

  const close = useCallback((): void => {
    if (unsaved.current === null) setClicked(null);
  }, []);

  const closeNote = useCallback((): void => {
    setClicked(null);
  }, []);

  const leave = useCallback((event: MouseEvent): void => {
    if (event === openedBy.current || unsaved.current !== null) return;

    const inBox = isInBox(event);

    setClicked((was) => (was?.kind === "note" && inBox ? was : null));
  }, []);

  useMarkPanel(open, leave);

  return { clicked, unsaved, open, close, closeNote };
}

export function useHighlightPanel(revisions: HighlightsView["revisions"]) {
  const [draft, setDraft, unavailable] = useSelectionDraft(revisions);
  const { clicked, close, ...note } = useClicked();

  const panel = useMemo<Panel | null>(
    () =>
      draft === null || clicked?.kind === "note"
        ? clicked
        : { kind: "keep", key: keyOf(draft.target), draft },
    [draft, clicked],
  );

  const dismiss = useCallback((): void => {
    setDraft(null);
    close();
  }, [setDraft, close]);

  const shown = useLatest(panel);

  const reopen = useCallback(
    (kept: Readonly<KeepDraft>): void => {
      if (shown.current !== null) return;

      const selection = document.getSelection();

      selection?.removeAllRanges();
      selection?.addRange(kept.range);
      setDraft(kept);
    },
    [setDraft, shown],
  );

  return { ...note, panel, shown, dismiss, reopen, unavailable };
}
