import { useId } from "react";

import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import { KEY_POINTS_LABEL, SUMMARY_LABEL } from "../../../src/core/contract/reader-text.ts";
import { keyed } from "../base/keyed.ts";
import { DIGEST_PENDING } from "../data/reader-text.ts";
import { TopicLink } from "../frame/TopicLink.tsx";
import { Tags } from "./Tags.tsx";

const NO_TAGS: ReadonlyArray<string> = [];

export function ReaderFiled({
  topic,
  topicKey,
  digest,
}: Readonly<{ topic: string | null; topicKey: string | null; digest: ItemDetail["digest"] }>) {
  const tags = digest?.tags ?? NO_TAGS;
  if (topic === null && tags.length === 0) return null;

  return (
    <p className="rd-filed">
      {topic === null || topicKey === null ? null : <TopicLink name={topic} topicKey={topicKey} />}
      <Tags tags={tags} />
    </p>
  );
}

export function ReaderSummary({
  digest,
  id,
}: Readonly<{ digest: NonNullable<ItemDetail["digest"]>; id: string }>) {
  const labelId = useId();

  return (
    <aside id={id} className="rd-agent" aria-labelledby={labelId}>
      <h3 id={labelId} className="rd-h" tabIndex={-1}>
        {SUMMARY_LABEL}
      </h3>
      <p className="rd-summary" dir="auto">
        {digest.summary}
      </p>
      <ul role="list" className="rd-points" aria-label={KEY_POINTS_LABEL}>
        {keyed(digest.keyPoints).map(({ key, text }) => (
          <li key={key} dir="auto">
            {text}
          </li>
        ))}
      </ul>
    </aside>
  );
}

export function DigestWait() {
  return (
    <div className="rd-dig rd-wait">
      <h3 className="rd-h">{SUMMARY_LABEL}</h3>
      <p className="rd-note">{DIGEST_PENDING}</p>
      <i className="rd-wait-line" aria-hidden="true" />
    </div>
  );
}
