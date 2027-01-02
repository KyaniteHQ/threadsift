import { unitIndexAt } from "../../../src/core/contract/code-points.ts";
import { selectorAt } from "../../../src/core/contract/highlight-anchor.ts";
import type { PlacedSelector } from "../../../src/core/contract/highlight-anchor.ts";
import type { HighlightTarget } from "../../../src/core/contract/highlight-contract.ts";
import { copiedText, holdsDrawn, projectDom } from "./dom-projection.ts";
import { targetOfKey } from "./highlight-target.ts";
import { selectedText } from "./selected-text.ts";

export interface SelectionDraft {
  readonly target: HighlightTarget;
  readonly selector: PlacedSelector;
  readonly range: Range;
  readonly copied: string;
}

function trimmed(text: string, start: number, end: number) {
  const chosen = text.slice(
    unitIndexAt(text, start) ?? text.length,
    unitIndexAt(text, end) ?? text.length,
  );

  const lead = chosen.length - chosen.trimStart().length;
  const trail = chosen.length - chosen.trimEnd().length;

  return { from: start + lead, to: end - trail };
}

export function draftOf(selection: Selection): SelectionDraft | null {
  const selected = selectedText(selection);

  if (selected === null) return null;

  const { body, range } = selected;
  const target = targetOfKey(body.dataset["target"] ?? "");
  const projection = projectDom(body);
  const span = projection.spanOf(range);

  if (target === null || span === null) return null;

  const { from, to } = trimmed(projection.text, span.start, span.end);
  const selector = from < to ? selectorAt(projection.text, from, to - from) : null;

  return selector === null
    ? null
    : {
        target,
        selector,
        range,
        copied: holdsDrawn(body, range) ? copiedText(body, range) : selector.exact,
      };
}
