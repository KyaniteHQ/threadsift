import { memo } from "react";

import type { Entry } from "../../../src/core/contract/highlights-page-contract.ts";
import { itemPath } from "../../../src/core/contract/item-path.ts";
import { HIGHLIGHTS_PAGE } from "../base/highlights-page-text.ts";
import { languageOf } from "../base/language.ts";
import { SourceMark } from "../frame/SourceMark.tsx";
import { InternalLink } from "../kit/InternalLink.tsx";
import { entryGroups, entryKey } from "./highlight-groups.ts";
import type { EntryGroup } from "./highlight-groups.ts";
import { HighlightEntry } from "./HighlightEntry.tsx";
import { ItemPicture } from "./ItemPicture.tsx";

const HighlightGroup = memo(function HighlightGroup({
  group: { item, entries },
}: Readonly<{ group: EntryGroup }>) {
  return (
    <li className="hp-group" data-topic={item.topicColor ?? "none"}>
      {entries.map((entry) => (
        <HighlightEntry key={entryKey(entry)} entry={entry} />
      ))}
      <InternalLink className="hp-from" to={itemPath(item.id)}>
        <ItemPicture image={item.image} />
        <span className="hp-item">
          <strong
            dir="auto"
            lang={item.title === null ? undefined : languageOf(item.titleLanguage)}
          >
            {item.title ?? HIGHLIGHTS_PAGE.untitled}
          </strong>
          <SourceMark source={item.source} />
        </span>
      </InternalLink>
    </li>
  );
});

export function HighlightGroups({ entries }: Readonly<{ entries: ReadonlyArray<Entry> }>) {
  return entryGroups(entries).map((group) => <HighlightGroup key={group.key} group={group} />);
}
