import { Dialog as Base } from "@base-ui/react/dialog";
import type { ReactNode } from "react";

import { FLOAT_CLASS, PORTAL_ROOT } from "./float.ts";

export function Dialog({
  open,
  onOpenChange,
  title,
  children,
}: Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
}>) {
  return (
    <Base.Root open={open} onOpenChange={onOpenChange}>
      <Base.Portal container={PORTAL_ROOT}>
        <Base.Backdrop className="fixed inset-0 z-(--z-popover) bg-scrim" />
        <Base.Viewport className="fixed inset-0 z-(--z-popover) grid place-items-center overflow-y-auto p-s4">
          <Base.Popup
            className={`${FLOAT_CLASS} grid w-full max-w-confirm gap-s4 rounded-r3 p-s5 text-body leading-text`}
          >
            <Base.Title className="m-0 font-display text-h2 font-[600] leading-title tracking-display text-balance">
              {title}
            </Base.Title>
            {children}
          </Base.Popup>
        </Base.Viewport>
      </Base.Portal>
    </Base.Root>
  );
}

export function DialogText({ children }: Readonly<{ children: ReactNode }>) {
  return <Base.Description className="m-0">{children}</Base.Description>;
}

export function DialogActions({ children }: Readonly<{ children: ReactNode }>) {
  return <div className="flex flex-wrap justify-end gap-s2 phone:*:flex-1">{children}</div>;
}

export function DialogClose({ children }: Readonly<{ children: ReactNode }>) {
  return <Base.Close className="btn">{children}</Base.Close>;
}
