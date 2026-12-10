import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";

import { NOTHING } from "../../src/core/contract/nothing.ts";
import { watchPopover, watchSheet } from "./panel-dismissal.ts";
import { showPanel } from "./panel-dom.ts";
import type { Carry, CarryStore, PanelForm, PanelRefs } from "./panel-dom.ts";
import type { Squeeze } from "./panel-place.ts";

type View = Readonly<{ open: boolean; refocusOpener: boolean }>;

const CLOSED: View = { open: false, refocusOpener: false };

const NO_CARRY: Carry = { focusKey: null, scrollTop: 0 };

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

function useShownAs(open: boolean, form: PanelForm, refs: PanelRefs, carry: CarryStore) {
  const { modal, spot, masthead, squeeze } = form;

  useLayoutEffect(() => {
    if (!open) {
      carry.write(NO_CARRY);

      return NOTHING;
    }

    const listeners = new AbortController();

    showPanel(refs, { modal, spot, masthead, squeeze }, carry, listeners.signal);

    return () => {
      listeners.abort();
    };
  }, [open, modal, spot, masthead, squeeze, refs, carry]);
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

export function usePanel(
  narrow: boolean,
  { view, setView, carry }: Readonly<PanelState>,
  masthead?: RefObject<HTMLElement | null>,
) {
  const [spot, squeeze] = useState<Squeeze | null>(null);

  if (spot !== null && (narrow || !view.open)) squeeze(null);

  const modal = narrow || spot !== null;
  const opener = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDialogElement>(null);
  const refs = useMemo(() => ({ opener, panel }), [opener, panel]);

  const close = useCallback(
    (refocusOpener: boolean) => {
      setView({ open: false, refocusOpener });
    },
    [setView],
  );

  useShownAs(view.open, { modal, spot, masthead, squeeze }, refs, carry);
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

  return { open: view.open, modal, toggle, closeToOpener, dismiss, opener, panel };
}
