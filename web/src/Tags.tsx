import { keyed } from "./keyed.ts";
import { tagHue } from "./tag-hue.ts";

export function Tags({ tags }: Readonly<{ tags: readonly string[] }>) {
  if (tags.length === 0) return null;

  return (
    <span className="tags">
      {keyed(tags).map(({ key, text }) => (
        <span key={key} className="tag" data-tag={tagHue(text)}>
          <i className="tag-dot" />
          <bdi dir="auto">{text}</bdi>
        </span>
      ))}
    </span>
  );
}
