import { useEffect, useEffectEvent } from "react";

import { DELETE_DIALOG_CLASS } from "./DeleteItem.tsx";
import { PANEL_SELECTOR } from "./panel-dom.ts";
import { SHORTCUTS } from "./reader-shortcuts.ts";
import type { Shortcut } from "./reader-shortcuts.ts";
import { onItem } from "./routing.ts";

const TYPING = `input, textarea, select, ${PANEL_SELECTOR}, [popover], [contenteditable]`;
const POPOVER_OPEN = ":popover-open";
const DELETE_DIALOG_OPEN = `dialog.${DELETE_DIALOG_CLASS}[open]`;
const SIDEWAYS = "pre, .tbl";

interface KeyActions {
  readonly openId: number | null;
  readonly covered: boolean;
  readonly arrows: boolean;
  readonly step: (direction: 1 | -1) => void;
  readonly toggle: (id: number) => void;
  readonly close: () => void;
  readonly focusSearch: () => void;
  readonly jump: (shortcut: Shortcut) => boolean;
}

const JUMPS: ReadonlyMap<string, Shortcut> = new Map(
  Object.values(SHORTCUTS).map((shortcut) => [shortcut.toLowerCase(), shortcut]),
);

function rowIdOf(target: Element | null): number | null {
  const key = target?.closest<HTMLElement>("article.it")?.dataset["key"];
  const id = Number(key);

  return key === undefined || Number.isNaN(id) ? null : id;
}

function inPasteBox(event: KeyboardEvent): boolean {
  return event.composedPath().some((node) => node instanceof Element && node.matches(".paste"));
}

function jumpsTo(key: string, actions: KeyActions): boolean {
  const shortcut = JUMPS.get(key.toLowerCase());

  return shortcut !== undefined && actions.jump(shortcut);
}

function press(event: KeyboardEvent, target: Element | null, actions: KeyActions): void {
  const { key } = event;
  const scrollsSideways = (target?.closest(SIDEWAYS) ?? null) !== null;

  if (
    (key === "ArrowLeft" || key === "ArrowRight") &&
    actions.arrows &&
    onItem() &&
    !event.shiftKey &&
    !scrollsSideways
  ) {
    event.preventDefault();
    actions.step(key === "ArrowRight" ? 1 : -1);
  } else if (key === "j" || key === "k") {
    event.preventDefault();
    actions.step(key === "j" ? 1 : -1);
  } else if (key === "m" || key === "M") {
    const id = actions.covered ? actions.openId : (rowIdOf(target) ?? actions.openId);

    if (id !== null) {
      event.preventDefault();
      actions.toggle(id);
    }
  } else if (key === "/" && !actions.covered) {
    event.preventDefault();
    actions.focusSearch();
  } else if (jumpsTo(key, actions)) {
    event.preventDefault();
  } else if (
    key === "Escape" &&
    onItem() &&
    !inPasteBox(event) &&
    document.querySelector(POPOVER_OPEN) === null
  ) {
    event.preventDefault();
    actions.close();
  }
}

export function useLibraryKeys(actions: KeyActions): void {
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target instanceof Element ? event.target : null;
    const modified = event.metaKey || event.ctrlKey || event.altKey;

    const libraryKeysOff =
      target === null ||
      target.closest(TYPING) !== null ||
      document.querySelector(DELETE_DIALOG_OPEN) !== null;

    if (!event.defaultPrevented && !modified && !libraryKeysOff) {
      press(event, target, actions);
    }
  });

  useEffect(() => {
    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, []);
}
