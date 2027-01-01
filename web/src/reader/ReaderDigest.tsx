import { useId, useMemo } from "react";

import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import {
  FROM_COMMENTS_LABEL,
  KEY_POINTS_LABEL,
  TAGS_LABEL,
  TOPIC_LABEL,
} from "../../../src/core/contract/reader-text.ts";
import { keyed } from "../base/keyed.ts";
import { languageOf } from "../base/language.ts";
import { TopicLink } from "../frame/TopicLink.tsx";
import type { SectionIds } from "./reader-sections.ts";
import { DIGEST_PENDING } from "./reader-text.ts";
import { Tags } from "./Tags.tsx";
import type { ShownTag } from "./Tags.tsx";

export function ReaderFiled({
  topic,
  topicKey,
  tags,
}: Readonly<{
  topic: string | null;
  topicKey: string | null;
  tags: ReadonlyArray<ShownTag>;
}>) {
  const filed = topic !== null && topicKey !== null;

  if (!filed && tags.length === 0) return null;

  return (
    <dl className="rd-filed">
      {filed ? (
        <div>
          <dt>{TOPIC_LABEL}</dt>
          <dd>
            <TopicLink name={topic} topicKey={topicKey} />
          </dd>
        </div>
      ) : null}
      {tags.length === 0 ? null : (
        <div>
          <dt>{TAGS_LABEL}</dt>
          <dd>
            <Tags tags={tags} />
          </dd>
        </div>
      )}
    </dl>
  );
}

function DigestPart({
  id,
  label,
  lines,
  language,
}: Readonly<{ id: string; label: string; lines: ReadonlyArray<string>; language: string | null }>) {
  const labelId = useId();

  return lines.length === 0 ? null : (
    <aside id={id} className="rd-agent" aria-labelledby={labelId}>
      <h2 id={labelId} className="rd-h" tabIndex={-1}>
        {label}
      </h2>
      <ul role="list" className="rd-points">
        {keyed(lines).map(({ key, text }) => (
          <li key={key} dir="auto" lang={languageOf(language)}>
            {text}
          </li>
        ))}
      </ul>
    </aside>
  );
}

export function ReaderDigest({
  digest: { keyPoints, fromComments },
  language,
  ids,
}: Readonly<{
  digest: NonNullable<ItemDetail["digest"]>;
  language: string | null;
  ids: SectionIds;
}>) {
  const commentLines = useMemo(() => fromComments.map(({ text }) => text), [fromComments]);

  return (
    <>
      <DigestPart
        id={ids.keyPoints}
        label={KEY_POINTS_LABEL}
        lines={keyPoints}
        language={language}
      />
      <DigestPart
        id={ids.fromComments}
        label={FROM_COMMENTS_LABEL}
        lines={commentLines}
        language={language}
      />
    </>
  );
}

export function DigestWait() {
  return (
    <div className="rd-dig rd-wait">
      <p className="rd-note">{DIGEST_PENDING}</p>
      <i className="rd-wait-line" aria-hidden="true" />
    </div>
  );
}
