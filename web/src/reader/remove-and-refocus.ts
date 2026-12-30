import { watchFocus } from "../base/focus-watch.ts";
import { readerTitleOf } from "./reader-title.ts";

export function neighbourOf(entry: Element): HTMLElement | null {
  const next = entry.nextElementSibling ?? entry.previousElementSibling;

  return next?.querySelector<HTMLElement>(".btn") ?? null;
}

export async function removeAndRefocus(
  entry: Element | null,
  removed: () => Promise<boolean>,
): Promise<void> {
  const neighbour = entry === null ? null : neighbourOf(entry);
  const title = entry === null ? null : readerTitleOf(entry);
  const focus = watchFocus();

  try {
    if ((await removed()) && focus.unmoved()) {
      (neighbour?.isConnected === true ? neighbour : title)?.focus();
    }
  } finally {
    focus.stop();
  }
}
