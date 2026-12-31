export function readerTitle(): HTMLElement | null {
  return document.querySelector<HTMLElement>("[data-reader-title]");
}
