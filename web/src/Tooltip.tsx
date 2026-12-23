import { Tooltip as Base } from "@base-ui/react/tooltip";
import { useState } from "react";
import type { ReactElement } from "react";

import { FLOAT_CLASS, PORTAL_ROOT, floatGap } from "./float.ts";
import { useEscapeDismissal } from "./use-escape-dismissal.ts";

export function Tooltip({
  text,
  disabled = false,
  children,
}: Readonly<{ text: string; disabled?: boolean; children: Readonly<ReactElement> }>) {
  const [open, setOpen] = useState(false);

  useEscapeDismissal(
    () => open,
    () => {
      setOpen(false);
    },
  );

  return (
    <Base.Root open={open} onOpenChange={setOpen} disabled={disabled}>
      <Base.Trigger render={children} />
      <Base.Portal container={PORTAL_ROOT}>
        <Base.Positioner className="z-(--z-popover)" side="bottom" sideOffset={floatGap}>
          <Base.Popup
            className={`${FLOAT_CLASS} max-w-pop rounded-r1 px-s2 py-s1 text-label leading-label`}
          >
            {text}
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
