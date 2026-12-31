import { Popover } from "@base-ui/react/popover";
import { useId } from "react";

import { helpName } from "../base/text.ts";
import { HELP_BUTTON_CLASS } from "./button-class.ts";
import { Icon } from "./Icon.tsx";
import { POPUP_CLASS } from "./popup-class.ts";

export function HelpTip({
  id,
  name,
  text,
}: Readonly<{ id?: string | undefined; name: string; text: string }>) {
  const ownId = useId();
  const textId = id ?? ownId;

  return (
    <>
      <Popover.Root>
        <Popover.Trigger
          openOnHover
          className={HELP_BUTTON_CLASS}
          aria-label={helpName(name)}
          aria-describedby={textId}
        >
          <Icon name="info" />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner className="z-40" sideOffset={4} collisionPadding={8}>
            <Popover.Popup
              className={`${POPUP_CLASS} max-w-panel p-4`}
              aria-label={name}
              initialFocus={false}
              finalFocus={false}
            >
              {text}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
      <span id={textId} className="sr-only">
        {text}
      </span>
    </>
  );
}
