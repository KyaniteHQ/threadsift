const SEPARATOR = " ";

export function idsAttribute(ids: ReadonlyArray<number>): string {
  return ids.join(SEPARATOR);
}

export function highlightIds(attribute: string): Array<number> {
  return attribute.split(SEPARATOR).map(Number);
}

export function markIds(mark: HTMLElement): Array<number> {
  return highlightIds(mark.dataset["highlights"] ?? "");
}

export const MARK_SELECTOR = "mark[data-highlights]";

export function firstMarkOf(ids: ReadonlyArray<number>): HTMLElement | null {
  return ids.length === 0
    ? null
    : document.querySelector<HTMLElement>(ids.map((id) => `mark[data-highlights~="${id}"]`).join());
}
