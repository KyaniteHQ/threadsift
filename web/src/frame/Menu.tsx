import { Menu as Base } from "@base-ui/react/menu";
import { useCallback, useRef } from "react";
import type { MouseEvent, ReactNode } from "react";

import { useFollow } from "../base/use-follow.ts";
import { OPENER_CLASS } from "../kit/button-class.ts";
import { Icon } from "../kit/Icon.tsx";
import { POPUP_CLASS } from "../kit/popup-class.ts";

const MENU_POPUP_CLASS = `${POPUP_CLASS} w-menu py-2`;

const ROW_CLASS =
  "flex min-h-11 w-full cursor-pointer items-center gap-3 px-5 py-1 text-start text-body no-underline -outline-offset-2 data-highlighted:bg-tint aria-[current]:font-ctl";

export function Menu({ label, children }: Readonly<{ label: ReactNode; children: ReactNode }>) {
  const leaves = useRef(false);

  const opened = useCallback((open: boolean) => {
    if (open) leaves.current = false;
  }, []);

  const pressed = useCallback(({ target }: Readonly<Pick<MouseEvent, "target">>) => {
    leaves.current = target instanceof Element && target.closest("a") !== null;
  }, []);

  const refocuses = useCallback(() => !leaves.current, []);

  return (
    <Base.Root modal={false} onOpenChange={opened}>
      <Base.Trigger className={OPENER_CLASS}>
        {label}
        <Icon name="chevron" className="size-4" />
      </Base.Trigger>
      <Base.Portal>
        <Base.Positioner className="z-40" align="end" sideOffset={4} collisionPadding={8}>
          <Base.Popup className={MENU_POPUP_CLASS} finalFocus={refocuses} onClickCapture={pressed}>
            {children}
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}

export function MenuLink({
  to,
  current,
  topic,
  children,
}: Readonly<{
  to: string;
  current: "page" | "true" | undefined;
  topic?: number;
  children: ReactNode;
}>) {
  return (
    <Base.LinkItem
      className={ROW_CLASS}
      href={to}
      aria-current={current}
      data-topic={topic}
      closeOnClick
      onClick={useFollow(to)}
    >
      {children}
      {current === undefined ? null : <Icon name="check" className="ms-auto size-5" />}
    </Base.LinkItem>
  );
}

export function MenuLine() {
  return <Base.Separator className="mx-5 my-2 h-px bg-line" />;
}

export function MenuAction({
  run,
  staysOpen = false,
  children,
}: Readonly<{ run: () => void; staysOpen?: boolean; children: ReactNode }>) {
  return (
    <Base.Item className={ROW_CLASS} closeOnClick={!staysOpen} onClick={run}>
      {children}
    </Base.Item>
  );
}
