import type { Highlight } from "../../../src/core/contract/highlight-contract.ts";
import { copiedText, holdsDrawn } from "./dom-projection.ts";
import { HIDDEN_TAG } from "./highlight-ids.ts";
import { BODY_SELECTOR } from "./highlight-target.ts";

export function copiedHighlight({
  id,
  selector,
}: Readonly<Pick<Highlight, "id" | "selector">>): string {
  const marks = Array.from(
    document.querySelectorAll(`${BODY_SELECTOR} mark[data-highlights~="${String(id)}"]`),
  );
  const shown = marks.filter(
    (mark) => mark.closest(`${HIDDEN_TAG}, [data-projection-ignore]`) === null,
  );
  const first = shown.at(0);
  const last = shown.at(-1);
  const body = first?.closest(BODY_SELECTOR);

  if (first === undefined || last === undefined || !body) return selector.exact;

  const range = document.createRange();

  range.setStartBefore(first);
  range.setEndAfter(last);

  return marks.some((mark) => mark.closest(HIDDEN_TAG) !== null) || holdsDrawn(body, range)
    ? copiedText(body, range)
    : selector.exact;
}
