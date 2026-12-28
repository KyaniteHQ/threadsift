import { Menu as Base } from "@base-ui/react/menu";
import { createContext, use, useCallback, useRef } from "react";
import type { ReactNode, RefObject } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import {
  BACKDROP_CLASS,
  LIST_CLASS,
  PORTAL_ROOT,
  ROW_CLASS,
  floatGap,
  refusedPress,
} from "../base/float.ts";
import { useNavigate } from "../base/navigate-context.ts";
import { provided } from "../base/provided.ts";
import { useInternalLink } from "../base/routing.ts";
import { useShell } from "./shell-context.ts";

const LINK_CLASS = `${ROW_CLASS} w-full px-s5 text-start text-body text-text no-underline underline-offset-[0.42em] decoration-(length:--current-w) aria-[current]:underline`;

type Exit = Readonly<{ refocusTrigger: boolean; after: () => void }>;

const TO_TRIGGER: Exit = { refocusTrigger: true, after: NOTHING };
const ELSEWHERE: Exit = { refocusTrigger: false, after: NOTHING };

const ExitContext = createContext<RefObject<Exit> | null>(null);

type ChangeDetails = Readonly<Pick<Base.Root.ChangeEventDetails, "reason" | "cancel">>;

function movedAway(reason: Base.Root.ChangeEventReason): boolean {
  return reason === "outside-press" || reason === "focus-out";
}

function useExit(narrow: boolean, onOpenChange: (open: boolean) => void) {
  const exitRef = useRef(TO_TRIGGER);

  const change = useCallback(
    (next: boolean, details: ChangeDetails) => {
      if (refusedPress(narrow, details)) return;

      if (next) exitRef.current = TO_TRIGGER;
      else if (movedAway(details.reason)) exitRef.current = ELSEWHERE;

      onOpenChange(next);
    },
    [narrow, onOpenChange],
  );

  const settle = useCallback((shown: boolean) => {
    if (!shown) exitRef.current.after();
  }, []);

  return { exitRef, change, settle };
}

function ClickAway({ shown, close }: Readonly<{ shown: boolean; close: () => void }>) {
  return (
    <Base.Portal container={PORTAL_ROOT}>
      <Base.Backdrop className={BACKDROP_CLASS} hidden={!shown} onClick={close} />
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
  const { exitRef, change, settle } = useExit(narrow, onOpenChange);
  const actionsRef = useRef<Base.Root.Actions | null>(null);

  const close = useCallback(() => {
    actionsRef.current?.close();
  }, []);

  return (
    <Base.Root
      open={open}
      onOpenChange={change}
      onOpenChangeComplete={settle}
      modal={narrow}
      actionsRef={actionsRef}
    >
      <ExitContext value={exitRef}>
        <ClickAway shown={narrow} close={close} />
        {children}
      </ExitContext>
    </Base.Root>
  );
}

export function MenuTrigger({
  ref,
  label,
  className = "",
  children,
}: Readonly<{
  ref?: RefObject<HTMLButtonElement | null>;
  label?: string | undefined;
  className?: string;
  children: ReactNode;
}>) {
  return (
    <Base.Trigger ref={ref} className={`btn ${className}`} aria-label={label}>
      {children}
    </Base.Trigger>
  );
}

export function MenuPopup({ children }: Readonly<{ children: ReactNode }>) {
  const exitRef = provided(use(ExitContext), "MenuPopup");
  const refocusTrigger = useCallback(() => exitRef.current.refocusTrigger, [exitRef]);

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
  const exitRef = provided(use(ExitContext), "MenuLink");

  const follow = useInternalLink(
    useCallback(() => {
      exitRef.current = ELSEWHERE;
      navigate(to);
    }, [exitRef, navigate, to]),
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
  describedBy,
  ref,
  children,
}: Readonly<{
  run: () => void;
  staysOpen?: boolean;
  describedBy?: string;
  ref?: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}>) {
  const exitRef = provided(use(ExitContext), "MenuAction");

  const leave = useCallback(() => {
    exitRef.current = { refocusTrigger: false, after: run };
  }, [exitRef, run]);

  return (
    <Base.Item
      ref={ref}
      className={LINK_CLASS}
      closeOnClick={!staysOpen}
      aria-describedby={describedBy}
      onClick={staysOpen ? run : leave}
    >
      {children}
    </Base.Item>
  );
}
