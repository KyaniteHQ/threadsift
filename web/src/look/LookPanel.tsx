import { Popover } from "@base-ui/react/popover";

import { LOOK_MARK, LOOK_PANEL } from "../base/text.ts";
import { POPUP_CLASS } from "../kit/popup-class.ts";
import { SMALL_TITLE_CLASS } from "../kit/title-class.ts";
import type { Look } from "./look.ts";
import { LookFields, READER_ROWS } from "./LookFields.tsx";

const PANEL_CLASS = `${POPUP_CLASS} w-panel max-w-(--available-width) p-5`;

export function LookPanel({ look }: Readonly<{ look: Look }>) {
  return (
    <Popover.Root>
      <Popover.Trigger
        className="inline-grid size-11 place-items-center font-display text-h3 font-heading underline-offset-4 hover:underline data-popup-open:underline"
        aria-label={LOOK_PANEL}
      >
        {LOOK_MARK}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="z-40" align="end" sideOffset={4} collisionPadding={8}>
          <Popover.Popup className={PANEL_CLASS}>
            <Popover.Title className={`${SMALL_TITLE_CLASS} mb-4`}>{LOOK_PANEL}</Popover.Title>
            <LookFields look={look} rows={READER_ROWS} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
