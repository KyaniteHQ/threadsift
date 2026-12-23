import { memo, useId } from "react";

import type { IndexTopic } from "../../src/core/contract/topic-index-contract.ts";
import { topicPath } from "../../src/core/contract/topic-path.ts";
import { InternalLink } from "./InternalLink.tsx";
import { ItemPicture } from "./ItemPicture.tsx";
import { tagHue } from "./tag-hue.ts";

export const IndexRow = memo(function IndexRow({
  topic,
  picture,
}: Readonly<{ topic: IndexTopic; picture: boolean }>) {
  const lineId = useId();
  const { key, name, overviewLine, image, cover } = topic;

  return (
    <li className="ix-row" data-topic={tagHue(key)}>
      <h2 className="ix-name">
        <InternalLink
          className="rl-open"
          to={topicPath(key)}
          aria-describedby={overviewLine === null ? undefined : lineId}
        >
          <bdi dir="auto">{name}</bdi>
        </InternalLink>
      </h2>
      {overviewLine === null ? null : (
        <p id={lineId} className="ix-line" dir="auto">
          {overviewLine}
        </p>
      )}
      {picture ? <ItemPicture image={image} cover={cover} /> : null}
    </li>
  );
});
