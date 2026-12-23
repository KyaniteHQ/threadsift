import { MESSAGES, act } from "./messages.ts";
import type { ShownMessage } from "./messages.ts";

const CLOSED_BY_THE_BROWSER = "dialog:modal, [popover=auto]:popover-open";

function takesEscape(target: EventTarget | null): boolean {
  if (target instanceof HTMLSelectElement) return true;

  return target instanceof HTMLInputElement && target.type === "search" && target.value !== "";
}

type Press = Readonly<
  Pick<
    KeyboardEvent,
    "key" | "repeat" | "isComposing" | "defaultPrevented" | "target" | "preventDefault"
  >
>;

function isFree({ key, repeat, isComposing, defaultPrevented, target }: Press): boolean {
  return (
    key === "Escape" &&
    !repeat &&
    !isComposing &&
    !defaultPrevented &&
    !takesEscape(target) &&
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
