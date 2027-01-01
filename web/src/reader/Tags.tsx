import { tagItemsPath } from "../base/address.ts";
import { tagLinkLabel } from "../base/text.ts";
import { InternalLink } from "../kit/InternalLink.tsx";

export interface ShownTag {
  readonly name: string;
  readonly key: string | null;
}

export function Tags({ tags }: Readonly<{ tags: ReadonlyArray<ShownTag> }>) {
  return (
    <ul role="list" className="rd-tags">
      {tags.map(({ name, key }) => (
        <li key={name}>
          {key === null ? (
            <bdi dir="auto">{name}</bdi>
          ) : (
            <InternalLink
              className="rd-topic rd-tag"
              to={tagItemsPath(key)}
              aria-label={tagLinkLabel(name)}
            >
              <bdi dir="auto">{name}</bdi>
            </InternalLink>
          )}
        </li>
      ))}
    </ul>
  );
}
