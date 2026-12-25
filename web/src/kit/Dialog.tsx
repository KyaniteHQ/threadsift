import { Dialog as Base } from "@base-ui/react/dialog";
import type { ReactNode } from "react";

import { BACKDROP_CLASS, PORTAL_ROOT } from "../base/float.ts";
import { CLOSE_LABEL } from "../base/text.ts";
import { Icon } from "./Icon.tsx";

export function SheetDialog({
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
        <Base.Backdrop className={`${BACKDROP_CLASS} bg-scrim`} />
        <Base.Popup className="sheet">
          <div className="sheet-head">
            <Base.Title className="sheet-title">{title}</Base.Title>
            <Base.Close className="btn btn-quiet sheet-x" aria-label={CLOSE_LABEL}>
              <Icon name="close" className="ic" />
            </Base.Close>
          </div>
          {children}
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  );
}
