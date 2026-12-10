import type { Settings } from "../../design/system/settings-table.ts";
import type { ListItem } from "../../src/core/contract/item-wire.ts";
import { handleOf } from "../../src/core/contract/reader-text.ts";
import { Icon } from "./Icon.tsx";
import { tagHue } from "./tag-hue.ts";

function afterTitle(value: string | null, title: string | null): string {
  const text = value?.trim() ?? "";

  if (title === null || title === "" || !text.toLowerCase().startsWith(title.toLowerCase())) {
    return text;
  }

  const rest = text.slice(title.length);
  if (rest === "" || /^\s*\n/u.test(rest)) return rest.trimStart();
  if (/^[.!?。！？](?:\s|$)/u.test(rest)) return rest.slice(1).trimStart();
  return /[.!?。！？]$/u.test(title) && /^\s/u.test(rest) ? rest.trimStart() : text;
}

function CoverLines({ item }: Readonly<{ item: ListItem }>) {
  const title = item.digestTitle ?? item.title;
  const text = afterTitle(item.excerpt, title);
  const description = afterTitle(item.description, title);
  if (description || text) {
    return (
      <>
        {description && (
          <p dir="auto" className="cover-lead">
            {description}
          </p>
        )}
        {text && <p dir="auto">{text}</p>}
      </>
    );
  }

  const kept = item.firstKept;
  const comment = afterTitle(kept?.text ?? null, title);
  if (kept && comment) {
    return (
      <>
        {kept.author !== null && (
          <p dir="auto" className="cover-author">
            {handleOf(item.source, kept.author)}
          </p>
        )}
        <p dir="auto">{comment}</p>
      </>
    );
  }

  const { host, pathname } = new URL(item.normalizedUrl);
  return (
    <div className="cover-link">
      <p dir="auto">{host}</p>
      <p dir="auto">{pathname}</p>
    </div>
  );
}

export function ItemCover({
  item,
  layout,
}: Readonly<{ item: ListItem; layout: Settings["layout"] }>) {
  return (
    <div
      className="it-media it-tile"
      data-tag={item.digestTopic === null ? undefined : tagHue(item.digestTopic)}
      aria-hidden="true"
    >
      <div className="cover-body">
        <Icon name={`source-${item.source}`} className="ic" />
        {layout === "grid" && (
          <div className="cover-lines">
            <CoverLines item={item} />
          </div>
        )}
      </div>
    </div>
  );
}
