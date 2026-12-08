import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { NOTHING } from "../../src/core/contract/nothing.ts";
import {
  keepFocusShown,
  keepInWindow,
  type PanelRefs,
  watchPopover,
  watchSheet,
} from "./panel-dom.ts";

const FIRST_CHOICE = '.st-body input[type="radio"]:checked';

const FIRST_CONTROL = ".st-body :is(a[href], button)";

const KEYED = "[data-focus-key]";

const BODY = ".st-body";

type View = Readonly<{ open: boolean; refocusOpener: boolean }>;

const CLOSED: View = { open: false, refocusOpener: false };

interface Carry {
  readonly focusKey: string | null;
  readonly scrollTop: number;
}

const NO_CARRY: Carry = { focusKey: null, scrollTop: 0 };

interface CarryStore {
  readonly read: () => Carry;
  readonly write: (carry: Carry) => void;
}

function newCarryStore(): CarryStore {
  let held = NO_CARRY;

  return {
    read: () => held,
    write: (carry) => {
      held = carry;
    },
  };
}

export interface PanelState {
  readonly view: View;
  readonly setView: (view: View) => void;
  readonly carry: CarryStore;
}

export type MastheadPanel = "look" | "menu";

type Shown = Readonly<{
  owner: string | null;
  open: MastheadPanel | null;
  last: MastheadPanel;
  refocusOpener: boolean;
}>;

function freshShown(owner: string | null): Shown {
  return { owner, open: null, last: "look", refocusOpener: false };
}

function shownAfter(now: Shown, name: MastheadPanel, { open, refocusOpener }: View): Shown {
  if (open) return { ...now, open: name, last: name, refocusOpener: false };

  return now.open === name ? { ...now, open: null, last: name, refocusOpener } : now;
}

export function useMastheadPanels(
  owner: string | null,
): Readonly<Record<MastheadPanel, PanelState>> {
  const [shown, setShown] = useState<Shown>(() => freshShown(owner));
  const [carries] = useState(() => ({ look: newCarryStore(), menu: newCarryStore() }));

  if (shown.owner !== owner) setShown(freshShown(owner));

  const setters = useMemo(() => {
    const setterOf =
      (name: MastheadPanel) =>
      (view: View): void => {
        setShown((now) => shownAfter(now, name, view));
      };

    return { look: setterOf("look"), menu: setterOf("menu") };
  }, []);

  const current = shown.owner === owner ? shown : freshShown(owner);

  const viewOf = (name: MastheadPanel): View => ({
    open: current.open === name,
    refocusOpener: current.open === null && current.last === name && current.refocusOpener,
  });

  return {
    look: { view: viewOf("look"), setView: setters.look, carry: carries.look },
    menu: { view: viewOf("menu"), setView: setters.menu, carry: carries.menu },
  };
}

type Owned = Readonly<{ owner: string | null; view: View; carry: CarryStore }>;

function freshOwned(owner: string | null): Owned {
  return { owner, view: CLOSED, carry: newCarryStore() };
}

export function useHeldPanelState(owner: string | null): PanelState {
  const [owned, setOwned] = useState<Owned>(() => freshOwned(owner));

  if (owned.owner !== owner) setOwned(freshOwned(owner));

  const setView = useCallback((view: View) => {
    setOwned((now) => ({ ...now, view }));
  }, []);

  return owned.owner === owner
    ? { view: owned.view, setView, carry: owned.carry }
    : { view: CLOSED, setView, carry: owned.carry };
}

function keyOf(element: Element | null): string | null {
  return element?.closest<HTMLElement>(KEYED)?.dataset["focusKey"] ?? null;
}

function restoreInto(dialog: HTMLElement, { focusKey, scrollTop }: Readonly<Carry>): void {
  const body = dialog.querySelector(BODY);

  if (body !== null) body.scrollTop = scrollTop;

  const keyed = [...dialog.querySelectorAll<HTMLElement>(KEYED)].find(
    (each) => each.dataset["focusKey"] === focusKey,
  );

  (
    keyed ??
    dialog.querySelector<HTMLElement>(FIRST_CHOICE) ??
    dialog.querySelector<HTMLElement>(FIRST_CONTROL)
  )?.focus({ preventScroll: true });
}

function followFocus(dialog: HTMLElement, carry: CarryStore, signal: AbortSignal): void {
  let holder: Element | null = null;

  const note = (): void => {
    holder = document.activeElement;
    carry.write({ ...carry.read(), focusKey: keyOf(holder) });
  };

  const removals = new MutationObserver(() => {
    if (holder?.isConnected === false) restoreInto(dialog, carry.read());
  });

  if (dialog.contains(document.activeElement)) note();

  dialog.addEventListener("focusin", note, { signal });
  removals.observe(dialog, { childList: true, subtree: true });
  signal.addEventListener("abort", () => {
    removals.disconnect();
  });
}

function followInto(dialog: HTMLElement, carry: CarryStore, signal: AbortSignal): void {
  followFocus(dialog, carry, signal);

  const body = dialog.querySelector<HTMLElement>(BODY);

  if (body === null) return;

  body.addEventListener(
    "scroll",
    () => {
      carry.write({ ...carry.read(), scrollTop: body.scrollTop });
    },
    { signal },
  );

  keepFocusShown(body, signal);
}

function useShownAs(open: boolean, modal: boolean, refs: PanelRefs, carry: CarryStore) {
  useLayoutEffect(() => {
    const dialog = refs.panel.current;

    if (!open || dialog === null) {
      carry.write(NO_CARRY);

      return NOTHING;
    }

    const listeners = new AbortController();

    if (modal) {
      dialog.showModal();
    } else {
      dialog.show();
      keepInWindow(dialog, listeners.signal);
    }

    queueMicrotask(() => {
      if (listeners.signal.aborted) return;

      restoreInto(dialog, carry.read());
      followInto(dialog, carry, listeners.signal);
    });

    return () => {
      listeners.abort();
      dialog.close();
    };
  }, [open, modal, refs, carry]);
}

function useOpenerFocus({ open, refocusOpener }: View, refs: PanelRefs) {
  useEffect(() => {
    if (!open && refocusOpener) {
      refs.opener.current?.focus();
    }
  }, [open, refocusOpener, refs]);
}

function useDismissal(
  open: boolean,
  modal: boolean,
  refs: PanelRefs,
  close: (refocusOpener: boolean) => void,
) {
  useEffect(() => {
    const listeners = new AbortController();

    if (open) {
      (modal ? watchSheet : watchPopover)(refs, close, listeners.signal);
    }

    return () => {
      listeners.abort();
    };
  }, [open, modal, refs, close]);
}

export function usePanel(modal: boolean, { view, setView, carry }: Readonly<PanelState>) {
  const opener = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDialogElement>(null);
  const refs = useMemo(() => ({ opener, panel }), [opener, panel]);

  const close = useCallback(
    (refocusOpener: boolean) => {
      setView({ open: false, refocusOpener });
    },
    [setView],
  );

  useShownAs(view.open, modal, refs, carry);
  useOpenerFocus(view, refs);
  useDismissal(view.open, modal, refs, close);

  const toggle = useCallback(() => {
    if (view.open) {
      close(true);
    } else {
      setView({ open: true, refocusOpener: false });
    }
  }, [view.open, close, setView]);

  const closeToOpener = useCallback(() => {
    close(true);
  }, [close]);

  const dismiss = useCallback(() => {
    close(false);
  }, [close]);

  return { open: view.open, toggle, closeToOpener, dismiss, opener, panel };
}
