import { MESSAGES, act } from "../base/messages.ts";
import type { ShownMessage } from "../base/messages.ts";

const CLOSED_BY_THE_BROWSER = "dialog:modal, [popover=auto]:popover-open";

type Press = Readonly<
  Pick<KeyboardEvent, "key" | "repeat" | "isComposing" | "defaultPrevented" | "preventDefault">
>;

function isFree({ key, repeat, isComposing, defaultPrevented }: Press): boolean {
  return (
    key === "Escape" &&
    !repeat &&
    !isComposing &&
    !defaultPrevented &&
    document.querySelector(CLOSED_BY_THE_BROWSER) === null
  );
}

export function escapeMessage(message: ShownMessage): void {
  if (message.action?.onEscape === true) act(message);
  else MESSAGES.close(message.key);
}

export function escapeNewest(event: Press): void {
  const newest = MESSAGES.shown().at(-1);

  if (newest === undefined || !isFree(event)) return;

  event.preventDefault();
  escapeMessage(newest);
}
