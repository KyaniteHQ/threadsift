import { Tooltip as Base } from "@base-ui/react/tooltip";
import { useCallback, useRef } from "react";
import type { ReactElement } from "react";

import { FLOAT_CLASS, PORTAL_ROOT, floatGap } from "../base/float.ts";
import { useOpenWhileShown } from "../base/setting-context.ts";
import { useEscapeDismissal } from "../base/use-escape-dismissal.ts";

const NAME_CLASS = "max-w-[min(var(--pop-w),100vw-var(--s4))] px-s2 py-s1 text-label leading-label";
const HELP_CLASS = "max-w-[min(var(--help-w),100vw-var(--s4))] px-s4 py-s3 text-meta leading-ui";

export function Tooltip({
  text,
  disabled = false,
  help = false,
  children,
}: Readonly<{
  text: string;
  disabled?: boolean;
  help?: boolean;
  children: Readonly<ReactElement>;
}>) {
  const [open, setOpen] = useOpenWhileShown();
  const pressed = useRef(false);

  const change = useCallback(
    (next: boolean, { reason }: Readonly<Pick<Base.Root.ChangeEventDetails, "reason">>) => {
      if (!next && pressed.current && reason === "trigger-hover") return;

      if (!next) pressed.current = false;
      setOpen(next);
    },
    [setOpen],
  );

  useEscapeDismissal(
    () => open,
    () => {
      pressed.current = false;
      setOpen(false);
    },
  );

  const press = useCallback(() => {
    pressed.current = true;
    setOpen(true);
  }, [setOpen]);

  return (
    <Base.Root open={open} onOpenChange={change} disabled={disabled}>
      <Base.Trigger render={children} closeOnClick={!help} onClick={help ? press : undefined} />
      <Base.Portal container={PORTAL_ROOT}>
        <Base.Positioner className="z-(--z-popover)" side="bottom" sideOffset={floatGap}>
          <Base.Popup className={`${FLOAT_CLASS} rounded-r1 ${help ? HELP_CLASS : NAME_CLASS}`}>
            {text}
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
