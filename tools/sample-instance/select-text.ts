import type { Page } from "@playwright/test";

export async function selectText(page: Pick<Page, "evaluate">, exact: string): Promise<void> {
  await page.evaluate((text) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);

    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const at = (node.textContent ?? "").indexOf(text);

      if (at >= 0) {
        const range = document.createRange();

        range.setStart(node, at);
        range.setEnd(node, at + text.length);
        getSelection()?.removeAllRanges();
        getSelection()?.addRange(range);
        document.dispatchEvent(new Event("selectionchange"));
        node.parentElement?.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));

        return;
      }
    }
  }, exact);
}
