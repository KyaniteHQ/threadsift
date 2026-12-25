import { TAGS_LABEL } from "../../../src/core/contract/reader-text.ts";
import { keyed } from "../base/keyed.ts";
import { tagHue } from "./tag-hue.ts";

export function Tags({ tags }: Readonly<{ tags: ReadonlyArray<string> }>) {
  if (tags.length === 0) return null;

  return (
    <span className="tags" role="list" aria-label={TAGS_LABEL}>
      {keyed(tags).map(({ key, text }) => (
        <span key={key} className="tag" role="listitem" data-tag={tagHue(text)}>
          <i className="tag-dot" />
          <bdi dir="auto">{text}</bdi>
        </span>
      ))}
    </span>
  );
}
