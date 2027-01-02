import type { Item } from "../../../src/core/contract/item-wire.ts";
import { SourceLogo, hasLogo } from "../frame/SourceLogo.tsx";
import type { ReaderControls } from "../frame/use-reader-controls.ts";
import { Icon } from "../kit/Icon.tsx";
import { Tooltip } from "../kit/Tooltip.tsx";
import type { PanelState } from "../kit/use-panel.ts";
import type { Look } from "../look/look.ts";
import { LookPanel } from "../look/LookPanel.tsx";
import type { Steps } from "../store/reading-order.ts";
import { NEXT_ITEM, OPEN_LABELS, PREVIOUS_ITEM } from "./reader-text.ts";
import { ReaderMore } from "./ReaderMore.tsx";

const STEP_BUTTONS = [
  { direction: "previous", name: PREVIOUS_ITEM, icon: "up" },
  { direction: "next", name: NEXT_ITEM, icon: "down" },
] as const;

function StepButton({
  button: { direction, name, icon },
  step,
}: Readonly<{
  button: (typeof STEP_BUTTONS)[number];
  step: (direction: keyof Steps) => void;
}>) {
  function go(): void {
    step(direction);
  }

  return (
    <Tooltip text={name}>
      <button type="button" className="btn btn-plain rd-step" aria-label={name} onClick={go}>
        <Icon name={icon} className="ic" />
      </button>
    </Tooltip>
  );
}

function OriginalLink({ item }: Readonly<{ item: Item }>) {
  const label = OPEN_LABELS[item.source];

  return (
    <Tooltip text={label}>
      <a
        className="btn btn-plain rd-act"
        aria-label={label}
        href={item.originalUrl}
        target="_blank"
        rel="noopener noreferrer"
      >
        {hasLogo(item.source) ? (
          <SourceLogo source={item.source} />
        ) : (
          <Icon name="external" className="ic" />
        )}
      </a>
    </Tooltip>
  );
}

export function ReaderActions({
  item,
  controls: { steps, step, remove },
  look,
  panel,
  listsComments,
  toMine,
}: Readonly<{
  item: Item;
  controls: ReaderControls;
  look: Look;
  panel: PanelState;
  listsComments: boolean;
  toMine: boolean;
}>) {
  const { commentCount } = item;
  const toComments = !listsComments && commentCount !== null && commentCount.shown > 0;

  return (
    <div className="rd-actions">
      {STEP_BUTTONS.map((button) =>
        steps[button.direction] ? (
          <StepButton key={button.direction} button={button} step={step} />
        ) : null,
      )}
      <LookPanel look={look} panel={panel} />
      <OriginalLink item={item} />
      <ReaderMore item={item} toComments={toComments} toMine={toMine} remove={remove} />
    </div>
  );
}
