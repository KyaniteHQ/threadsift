import { TEXT } from "../../../src/core/contract/text-projection.ts";
import type { HastNode } from "../../../src/core/contract/text-projection.ts";
import { treeNodes } from "../../../src/core/contract/tree-nodes.ts";
import { APP_LANGUAGE } from "../base/language.ts";
import { Icon } from "../kit/Icon.tsx";
import type { CalloutKind } from "./callouts.ts";
import { highlightIds, idsAttribute } from "./highlight-ids.ts";
import { Mark } from "./Mark.tsx";
import type { PartProps } from "./MarkdownTree.tsx";
import { CALLOUT_NAMES } from "./reader-text.ts";

const ICONS = {
  note: "info",
  tip: "bulb",
  important: "speech",
  warning: "warn",
  caution: "stop",
} as const satisfies Readonly<Record<CalloutKind, string>>;

const isKind = (name: string | undefined): name is CalloutKind =>
  name !== undefined && Object.hasOwn(ICONS, name);

function markerHighlights(head: Readonly<HastNode>): string | null {
  const marker = head.children?.[0];
  const marks = marker === undefined ? [] : treeNodes(marker);
  const ids = marks.flatMap(({ tagName, properties }) =>
    tagName === "mark" ? highlightIds(TEXT.parse(properties?.dataHighlights)) : [],
  );

  return ids.length === 0 ? null : idsAttribute([...new Set(ids)]);
}

export function CalloutHead({
  node,
  children,
  "data-callout": written,
  "data-title": title,
}: Readonly<PartProps>) {
  const kind = isKind(written) ? written : null;
  const highlights = markerHighlights(node);
  const name = kind === null ? null : CALLOUT_NAMES[kind];
  const label = (
    <>
      <Icon
        name={ICONS[kind ?? "note"]}
        className="ic"
        {...(title === "own" && name !== null ? { label: name } : {})}
      />
      {title === "none" ? name : null}
    </>
  );

  return (
    <span className="callout-head">
      <span className="callout-kind" dir="ltr" lang={APP_LANGUAGE} data-projection-ignore="">
        {highlights === null ? label : <Mark data-highlights={highlights}>{label}</Mark>}
      </span>
      {children}
    </span>
  );
}
