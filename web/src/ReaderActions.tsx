import type { Item } from "../../src/core/contract/item-wire.ts";
import { CommentsButton } from "./CommentsButton.tsx";
import { Icon } from "./Icon.tsx";
import { LookPanel } from "./LookPanel.tsx";
import { NEXT_ITEM, OPEN_LABELS, PREVIOUS_ITEM } from "./reader-text.ts";
import { ReaderMore } from "./ReaderMore.tsx";
import type { Steps } from "./reading-order.ts";
import type { SideForm } from "./side-column.ts";
import type { PanelState } from "./use-panel.ts";
import type { ReaderControls } from "./use-reader-controls.ts";
import type { Look } from "./use-root.ts";
import { useTooltipGroup } from "./use-tooltip-group.ts";
import type { Tip } from "./use-tooltip-group.ts";

const STEP_BUTTONS = [
  { direction: "previous", name: PREVIOUS_ITEM, icon: "left" },
  { direction: "next", name: NEXT_ITEM, icon: "right" },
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
    <button
      type="button"
      className="btn btn-plain rd-step"
      aria-label={name}
      title={name}
      onClick={go}
    >
      <Icon name={icon} className="ic" />
    </button>
  );
}

function OriginalLink({ item, tip }: Readonly<{ item: Item; tip: Tip }>) {
  return (
    <a
      className="btn btn-plain rd-act"
      aria-label={OPEN_LABELS[item.source]}
      {...tip}
      href={item.originalUrl}
      target="_blank"
      rel="noopener noreferrer"
    >
      <span className="rd-act-l">{OPEN_LABELS[item.source]}</span>
      <Icon name="external" className="ic" />
    </a>
  );
}

export function ReaderActions({
  item,
  controls: { steps, step, remove },
  look,
  panel,
  side,
}: Readonly<{
  item: Item;
  controls: ReaderControls;
  look: Look;
  panel: PanelState;
  side: SideForm;
}>) {
  const { commentCount } = item;
  const counts = commentCount === null || commentCount.shown === 0 ? null : commentCount;
  const { actionTipFor } = useTooltipGroup();

  return (
    <div className="rd-actions">
      {STEP_BUTTONS.map((button) =>
        steps[button.direction] ? (
          <StepButton key={button.direction} button={button} step={step} />
        ) : null,
      )}
      {counts === null || side.commentsListed ? null : <CommentsButton counts={counts} />}
      <LookPanel look={look} panel={panel} />
      <OriginalLink item={item} tip={actionTipFor("open", OPEN_LABELS[item.source])} />
      <ReaderMore item={item} counts={counts} remove={remove} />
    </div>
  );
}
