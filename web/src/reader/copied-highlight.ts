import type { Highlight } from "../../../src/core/contract/highlight-contract.ts";
import { copiedText } from "./dom-projection.ts";
import { BODY_SELECTOR } from "./highlight-target.ts";

export function copiedHighlight({
  id,
  selector,
}: Readonly<Pick<Highlight, "id" | "selector">>): string {
  const marks = Array.from(
    document.querySelectorAll(`${BODY_SELECTOR} mark[data-highlights~="${String(id)}"]`),
  );
  const first = marks.at(0);
  const last = marks.at(-1);
  const body = first?.closest(BODY_SELECTOR);

  if (first === undefined || last === undefined || !body) return selector.exact;

  const range = document.createRange();

  range.setStartBefore(first);
  range.setEndAfter(last);

  return copiedText(body, range);
}
