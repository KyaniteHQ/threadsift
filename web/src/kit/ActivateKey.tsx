import { useId } from "react";
import type { ComponentProps } from "react";

import { OWNER_KEY } from "../base/access-text.ts";
import { BUTTONS_CLASS } from "./button-class.ts";
import { CheckOption } from "./CheckOption.tsx";
import { joined } from "./FormField.tsx";
import { SwapButton } from "./SwapButton.tsx";

export function ActivateKey({
  label,
  busyLabel,
  busy,
  wide,
  blocked,
  saved,
  setSaved,
  describedBy,
}: Pick<ComponentProps<typeof SwapButton>, "label" | "busyLabel" | "busy"> &
  Readonly<{
    wide: boolean;
    blocked: boolean;
    saved: boolean;
    setSaved: (saved: boolean) => void;
    describedBy: string | undefined;
  }>) {
  const savedId = useId();

  return (
    <>
      <CheckOption
        label={OWNER_KEY.keySaved}
        labelId={savedId}
        checked={saved}
        disabled={busy}
        onChange={setSaved}
      />
      <div className={BUTTONS_CLASS}>
        <SwapButton
          label={label}
          busyLabel={busyLabel}
          busy={busy}
          wide={wide}
          blocked={blocked || !saved}
          describedBy={joined(savedId, describedBy)}
        />
      </div>
    </>
  );
}
