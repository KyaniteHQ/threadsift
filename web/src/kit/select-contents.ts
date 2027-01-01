export function selectContents(element: HTMLElement | null): void {
  if (element === null) return;

  const range = document.createRange();
  range.selectNodeContents(element);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}
