import { useEffect, useEffectEvent } from "react";

import type { HighlightsView } from "../../../src/core/contract/highlight-contract.ts";
import { MESSAGES } from "../base/messages.ts";
import { reloadPage } from "../base/module-unavailable.ts";
import { OTHER_VERSION } from "../base/text.ts";
import type { SelectionDraft } from "./highlight-draft.ts";
import { BODY_SELECTOR, keyOf } from "./highlight-target.ts";
import { SELECT_FAILED } from "./reader-text.ts";

const SETTLE_MS = 150;

export interface KeepDraft extends SelectionDraft {
  readonly revision: number;
}

function revisionOf(draft: Readonly<SelectionDraft>, revisions: HighlightsView["revisions"]) {
  return draft.target.kind === "post" ? revisions.post : revisions.comments;
}

export function sameDraft(was: Readonly<KeepDraft>, next: Readonly<KeepDraft>): boolean {
  return (
    was.revision === next.revision &&
    keyOf(was.target) === keyOf(next.target) &&
    was.selector.hint === next.selector.hint &&
    was.selector.exact === next.selector.exact
  );
}

function watchSelection(read: () => void): () => void {
  let timer: number | undefined;
  let pressed = false;

  const settle = (): void => {
    window.clearTimeout(timer);
    timer = window.setTimeout(read, SETTLE_MS);
  };

  const onChange = (): void => {
    if (!pressed) settle();
  };

  const onDown = (): void => {
    pressed = true;
  };

  const onUp = (): void => {
    pressed = false;
    settle();
  };

  document.addEventListener("selectionchange", onChange);
  document.addEventListener("pointerdown", onDown, true);
  document.addEventListener("pointerup", onUp, true);
  document.addEventListener("pointercancel", onUp, true);

  return () => {
    window.clearTimeout(timer);
    document.removeEventListener("selectionchange", onChange);
    document.removeEventListener("pointerdown", onDown, true);
    document.removeEventListener("pointerup", onUp, true);
    document.removeEventListener("pointercancel", onUp, true);
  };
}

function inBody(selection: Selection): boolean {
  if (selection.rangeCount !== 1 || selection.isCollapsed) return false;

  const { commonAncestorContainer } = selection.getRangeAt(0);

  const element =
    commonAncestorContainer instanceof Element
      ? commonAncestorContainer
      : commonAncestorContainer.parentElement;

  return element?.closest(BODY_SELECTOR) instanceof Element;
}

async function draftFrom(selection: Selection | null): Promise<SelectionDraft | null> {
  if (selection === null || !inBody(selection)) return null;

  return (await import("./highlight-draft.ts")).draftOf(selection);
}

export function useSelectionDraft(
  revisions: HighlightsView["revisions"],
  selected: (draft: KeepDraft | null) => void,
): void {
  const read = useEffectEvent(async (): Promise<void> => {
    const found = await draftFrom(document.getSelection()).catch(() => {
      MESSAGES.show("selection", {
        text: SELECT_FAILED,
        action: { label: OTHER_VERSION.reload, run: reloadPage },
      });

      return null;
    });

    const revision = found === null ? null : revisionOf(found, revisions);

    selected(found === null || revision === null ? null : { ...found, revision });
  });

  useEffect(
    () =>
      watchSelection(() => {
        void read();
      }),
    [],
  );
}
