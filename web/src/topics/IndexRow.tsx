import { memo, useId } from "react";

import type { IndexTopic } from "../../../src/core/contract/topic-index-contract.ts";
import { topicPath } from "../../../src/core/contract/topic-path.ts";
import { ItemPicture } from "../frame/ItemPicture.tsx";
import { InternalLink } from "../kit/InternalLink.tsx";

export const IndexRow = memo(function IndexRow({
  topic,
  picture,
}: Readonly<{ topic: IndexTopic; picture: boolean }>) {
  const lineId = useId();
  const { key, name, color, overviewLine, source, image, cover } = topic;

  return (
    <li className="rl-row ix-row" data-topic={color}>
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
      {picture ? <ItemPicture image={image} source={source} cover={cover} /> : null}
    </li>
  );
});
