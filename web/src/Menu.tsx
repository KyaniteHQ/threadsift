import { Menu as Base } from "@base-ui/react/menu";
import { createContext, use, useCallback, useRef } from "react";
import type { ReactNode, RefObject } from "react";

import { NOTHING } from "../../src/core/contract/nothing.ts";
import {
  BACKDROP_CLASS,
  LIST_CLASS,
  PORTAL_ROOT,
  ROW_CLASS,
  floatGap,
  refusedPress,
} from "./float.ts";
import { useNavigate } from "./navigate-context.ts";
import { provided } from "./provided.ts";
import { useInternalLink } from "./routing.ts";
import { useShell } from "./shell-context.ts";

const LINK_CLASS = `${ROW_CLASS} w-full px-s4 text-start text-meta text-text no-underline aria-[current]:border-s-2 aria-[current]:border-acc-ink aria-[current]:bg-acc-soft aria-[current]:ps-[calc(var(--s4)-2px)] aria-[current]:font-[600]`;

const RefocusContext = createContext<RefObject<boolean> | null>(null);

type ChangeDetails = Readonly<Pick<Base.Root.ChangeEventDetails, "reason" | "cancel">>;

function movedAway(reason: Base.Root.ChangeEventReason): boolean {
  return reason === "outside-press" || reason === "focus-out";
}

function useExit(narrow: boolean, onOpenChange: (open: boolean) => void) {
  const refocusRef = useRef(true);

  const change = useCallback(
    (next: boolean, details: ChangeDetails) => {
      if (refusedPress(narrow, details)) return;

      if (next) refocusRef.current = true;
      else if (movedAway(details.reason)) refocusRef.current = false;

      onOpenChange(next);
    },
    [narrow, onOpenChange],
  );

  return { refocusRef, change };
}

function ClickAway({ close }: Readonly<{ close: () => void }>) {
  return (
    <Base.Portal container={PORTAL_ROOT}>
      <Base.Backdrop className={BACKDROP_CLASS} onClick={close} />
    </Base.Portal>
  );
}

export function Menu({
  open,
  onOpenChange = NOTHING,
  children,
}: Readonly<{
  open?: boolean | undefined;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}>) {
  const { narrow } = useShell().look;
  const { refocusRef, change } = useExit(narrow, onOpenChange);
  const actionsRef = useRef<Base.Root.Actions | null>(null);

  const close = useCallback(() => {
    actionsRef.current?.close();
  }, []);

  return (
    <Base.Root open={open} onOpenChange={change} modal={narrow} actionsRef={actionsRef}>
      <RefocusContext value={refocusRef}>
        {narrow ? <ClickAway close={close} /> : null}
        {children}
      </RefocusContext>
    </Base.Root>
  );
}

export function MenuTrigger({
  label,
  className = "",
  children,
}: Readonly<{ label?: string | undefined; className?: string; children: ReactNode }>) {
  return (
    <Base.Trigger className={`btn ${className}`} aria-label={label}>
      {children}
    </Base.Trigger>
  );
}

export function MenuPopup({ children }: Readonly<{ children: ReactNode }>) {
  const refocusRef = provided(use(RefocusContext), "MenuPopup");
  const refocusTrigger = useCallback(() => refocusRef.current, [refocusRef]);

  return (
    <Base.Portal container={PORTAL_ROOT}>
      <Base.Positioner className="z-(--z-popover)" align="end" sideOffset={floatGap}>
        <Base.Popup className={`${LIST_CLASS} w-menu`} finalFocus={refocusTrigger}>
          {children}
        </Base.Popup>
      </Base.Positioner>
    </Base.Portal>
  );
}

export function MenuGroup({
  label,
  labelHidden = false,
  children,
}: Readonly<{ label: string; labelHidden?: boolean; children: ReactNode }>) {
  return (
    <Base.Group>
      <Base.GroupLabel className={labelHidden ? "vh" : "px-s4 py-s2 text-muted wrap-anywhere"}>
        {label}
      </Base.GroupLabel>
      {children}
    </Base.Group>
  );
}

export function MenuRule() {
  return <Base.Separator className="my-s1 border-t border-line" />;
}

export function MenuLink({
  to,
  current,
  children,
}: Readonly<{
  to: string;
  current?: "page" | "true" | undefined;
  children: ReactNode;
}>) {
  const navigate = useNavigate();
  const refocusRef = provided(use(RefocusContext), "MenuLink");

  const follow = useInternalLink(
    useCallback(() => {
      refocusRef.current = false;
      navigate(to);
    }, [navigate, refocusRef, to]),
  );

  return (
    <Base.LinkItem
      className={LINK_CLASS}
      href={to}
      aria-current={current}
      closeOnClick
      onClick={follow}
    >
      {children}
    </Base.LinkItem>
  );
}

export function MenuAction({
  run,
  staysOpen = false,
  children,
}: Readonly<{ run: () => void; staysOpen?: boolean; children: ReactNode }>) {
  return (
    <Base.Item className={LINK_CLASS} closeOnClick={!staysOpen} onClick={run}>
      {children}
    </Base.Item>
  );
}
