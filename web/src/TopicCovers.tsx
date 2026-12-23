import { useCallback, useId, useMemo } from "react";

import type { CountedName } from "../../src/core/contract/filter-counts-contract.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { shortRows, visibleRows } from "./FilterGroups.tsx";
import type { Filtering } from "./Filters.tsx";
import { Icon } from "./Icon.tsx";
import { MoreTopics } from "./MoreTopics.tsx";
import { tagHue } from "./tag-hue.ts";
import { FILTER_GROUPS } from "./text.ts";
import { TopicPageLink } from "./TopicLink.tsx";
import { useToggle } from "./use-toggle.ts";

type Pictures = ReadonlyArray<Item> | null;

function topicPictures(items: Pictures): ReadonlyMap<string, string> {
  const pictures = new Map<string, string>();

  for (const { digestTopicKey: key, image } of items ?? []) {
    if (key !== null && image !== null && !pictures.has(key)) pictures.set(key, image.url);
  }

  return pictures;
}

function TopicCover({
  topic: { key, name, count },
  picture,
  chosen,
  choose,
}: Readonly<{
  topic: CountedName;
  picture: string | null;
  chosen: boolean;
  choose: Filtering["choose"];
}>) {
  const press = useCallback(() => {
    choose({ facet: "topic", value: chosen ? null : key });
  }, [choose, chosen, key]);

  return (
    <button
      type="button"
      className="tc"
      data-topic={tagHue(key)}
      aria-pressed={chosen}
      disabled={count === 0 && !chosen}
      onClick={press}
    >
      <span className="tc-name">
        <bdi dir="auto">{name}</bdi>
      </span>
      {picture === null ? null : <img src={picture} alt="" loading="lazy" decoding="async" />}
      {chosen ? <Icon name="check" className="ic tc-check" /> : null}
    </button>
  );
}

export function TopicCovers({
  filtering: { counts, filters, searching, choose },
  pictures,
}: Readonly<{ filtering: Filtering; pictures: Pictures }>) {
  const [all, toggleAll] = useToggle(false);
  const headingId = useId();
  const pictureOf = useMemo(() => topicPictures(pictures), [pictures]);
  const chosen = filters.topic;
  const visible = visibleRows({ rows: counts.topics, chosen, searching });
  const short = shortRows(visible, chosen);

  if (visible.length === 0) return null;

  return (
    <section className="tcs" aria-labelledby={headingId}>
      <h2 id={headingId} className="vh">
        {FILTER_GROUPS.topic}
      </h2>
      <ul role="list" className="tc-list" data-all={all || undefined}>
        {(all ? visible : short).map((topic) => (
          <li key={topic.key}>
            <TopicCover
              topic={topic}
              picture={pictureOf.get(topic.key) ?? null}
              chosen={topic.key === chosen}
              choose={choose}
            />
          </li>
        ))}
      </ul>
      {short.length < visible.length || chosen !== null ? (
        <p className="tc-more">
          {short.length < visible.length ? <MoreTopics all={all} toggle={toggleAll} /> : null}
          {chosen === null ? null : <TopicPageLink topicKey={chosen} />}
        </p>
      ) : null}
    </section>
  );
}
