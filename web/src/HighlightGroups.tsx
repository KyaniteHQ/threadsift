import { memo } from "react";

import type { Entry } from "../../src/core/contract/highlights-page-contract.ts";
import { itemPath } from "../../src/core/contract/item-path.ts";
import { entryGroups, entryKey } from "./highlight-groups.ts";
import type { EntryGroup } from "./highlight-groups.ts";
import { HighlightEntry } from "./HighlightEntry.tsx";
import { HIGHLIGHTS_PAGE } from "./highlights-page-text.ts";
import { InternalLink } from "./InternalLink.tsx";
import { ItemPicture } from "./ItemPicture.tsx";
import { SourceMark } from "./SourceMark.tsx";
import { tagHue } from "./tag-hue.ts";

const HighlightGroup = memo(function HighlightGroup({
  group: { item, entries },
}: Readonly<{ group: EntryGroup }>) {
  return (
    <li className="hp-group" data-topic={item.topicKey === null ? "none" : tagHue(item.topicKey)}>
      {entries.map((entry) => (
        <HighlightEntry key={entryKey(entry)} entry={entry} />
      ))}
      <InternalLink className="hp-from" to={itemPath(item.id)}>
        <ItemPicture image={item.image} />
        <span className="hp-item">
          <strong dir="auto">{item.title ?? HIGHLIGHTS_PAGE.untitled}</strong>
          <SourceMark source={item.source} />
        </span>
      </InternalLink>
    </li>
  );
});

export function HighlightGroups({ entries }: Readonly<{ entries: ReadonlyArray<Entry> }>) {
  return entryGroups(entries).map((group) => <HighlightGroup key={group.key} group={group} />);
}
