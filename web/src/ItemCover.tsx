import type { Settings } from "../../design/system/settings-table.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { handleOf } from "../../src/core/contract/reader-text.ts";
import { Icon } from "./Icon.tsx";
import { tagHue } from "./tag-hue.ts";

function afterTitle(value: string | null, title: string | null): string {
  const text = value?.trim() ?? "";

  if (title === null || title === "" || !text.toLowerCase().startsWith(title.toLowerCase()))
    return text;

  const rest = text.slice(title.length);
  if (/[\p{L}\p{N}]$/u.test(title) && /^[\p{L}\p{N}]/u.test(rest)) return text;

  return rest.replace(/^[\s.,:;!?–—-]+/u, "");
}

function CoverLines({ item }: Readonly<{ item: Item }>) {
  const title = item.digestTitle ?? item.title;
  const text = afterTitle(item.excerpt, title);
  const description = afterTitle(item.description, title);
  if (description || text) {
    return (
      <>
        {description && <p className="cover-lead">{description}</p>}
        {text && <p>{item.kind === "article" ? text.split("\n")[0] : text}</p>}
      </>
    );
  }

  const kept = item.firstKept;
  const comment = afterTitle(kept?.text ?? null, title);
  if (kept && comment) {
    return (
      <>
        {kept.author !== null && (
          <p className="cover-author">{handleOf(item.source, kept.author)}</p>
        )}
        <p>{comment}</p>
      </>
    );
  }

  const { host, pathname, search } = new URL(item.normalizedUrl);
  return (
    <div className="cover-link">
      <p>{host}</p>
      <p>
        {pathname}
        {search}
      </p>
    </div>
  );
}

export function ItemCover({ item, layout }: Readonly<{ item: Item; layout: Settings["layout"] }>) {
  return (
    <div
      className="it-media it-tile"
      data-tag={item.digestTopic === null ? undefined : tagHue(item.digestTopic)}
      aria-hidden="true"
    >
      <div className="cover-body">
        <Icon name={`source-${item.source}`} className="ic" />
        {layout === "grid" && (
          <div className="cover-lines" dir="auto">
            <CoverLines item={item} />
          </div>
        )}
      </div>
    </div>
  );
}
