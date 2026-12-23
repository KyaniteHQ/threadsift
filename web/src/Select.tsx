import { Select as Base } from "@base-ui/react/select";
import { useCallback, useState } from "react";

import {
  BACKDROP_CLASS,
  LIST_CLASS,
  PORTAL_ROOT,
  ROW_CLASS,
  floatGap,
  refusedPress,
} from "./float.ts";
import { Icon } from "./Icon.tsx";
import { useShell } from "./shell-context.ts";

export interface SelectOption<Value extends string> {
  readonly value: Value;
  readonly label: string;
}

function useOpen(narrow: boolean) {
  const [open, setOpen] = useState(false);

  const change = useCallback(
    (next: boolean, details: Readonly<Pick<Base.Root.ChangeEventDetails, "reason" | "cancel">>) => {
      if (!refusedPress(narrow, details)) setOpen(next);
    },
    [narrow],
  );

  const close = useCallback(() => {
    setOpen(false);
  }, []);

  return { open, change, close };
}

function Options({
  options,
  close,
}: Readonly<{ options: ReadonlyArray<SelectOption<string>>; close: (() => void) | null }>) {
  return (
    <Base.Portal container={PORTAL_ROOT}>
      {close === null ? null : <Base.Backdrop className={BACKDROP_CLASS} onClick={close} />}
      <Base.Positioner
        className="z-(--z-popover)"
        align="start"
        alignItemWithTrigger={false}
        sideOffset={floatGap}
      >
        <Base.Popup className={`${LIST_CLASS} min-w-(--anchor-width)`}>
          <Base.List>
            {options.map((option) => (
              <Base.Item
                key={option.value}
                value={option.value}
                className={`${ROW_CLASS} justify-between gap-s4 px-s3`}
              >
                <Base.ItemText>{option.label}</Base.ItemText>
                <Base.ItemIndicator className="flex" keepMounted>
                  <Icon name="check" className="ic ic-s in-data-[selected]:visible invisible" />
                </Base.ItemIndicator>
              </Base.Item>
            ))}
          </Base.List>
        </Base.Popup>
      </Base.Positioner>
    </Base.Portal>
  );
}

export function Select<Value extends string>({
  label,
  labelHidden = false,
  options,
  value,
  onChange,
}: Readonly<{
  label: string;
  labelHidden?: boolean;
  options: ReadonlyArray<SelectOption<Value>>;
  value: Value;
  onChange: (value: Value) => void;
}>) {
  const { narrow } = useShell().look;
  const { open, change, close } = useOpen(narrow);

  const pick = useCallback(
    (next: Value | null) => {
      if (next !== null) onChange(next);
    },
    [onChange],
  );

  return (
    <Base.Root
      items={options}
      value={value}
      onValueChange={pick}
      open={open}
      onOpenChange={change}
      modal={narrow}
    >
      <Base.Label className={labelHidden ? "vh" : "text-meta"}>{label}</Base.Label>
      <Base.Trigger className="btn justify-between">
        <Base.Value />
        <Icon name="chevron" className="ic ic-s" />
      </Base.Trigger>
      <Options options={options} close={narrow ? close : null} />
    </Base.Root>
  );
}
