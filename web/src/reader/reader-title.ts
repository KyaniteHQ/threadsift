export function readerTitleOf(element: Element): HTMLElement | null {
  return element.closest(".reader")?.querySelector<HTMLElement>(".rd-title") ?? null;
}
