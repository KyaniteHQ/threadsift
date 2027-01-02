import { TEXT } from "../../../src/core/contract/text-projection.ts";
import type { HastNode } from "../../../src/core/contract/text-projection.ts";
import { treeNodes } from "../../../src/core/contract/tree-nodes.ts";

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

export function firstMarkOf(ids: ReadonlyArray<number>): HTMLElement | null {
  return ids.length === 0
    ? null
    : document.querySelector<HTMLElement>(
        ids.map((id) => `mark[data-highlights~="${id}"]:not([hidden] *)`).join(),
      );
}

export function joinedHighlights(attributes: ReadonlyArray<string>): string | null {
  const ids = new Set(attributes.flatMap((attribute) => highlightIds(attribute)));

  return ids.size === 0 ? null : idsAttribute([...ids]);
}

export function highlightsWithin(node: Readonly<HastNode> | undefined): string | null {
  const marks = node === undefined ? [] : treeNodes(node);

  return joinedHighlights(
    marks.flatMap(({ tagName, properties }) =>
      tagName === "mark" ? [TEXT.parse(properties?.dataHighlights)] : [],
    ),
  );
}
