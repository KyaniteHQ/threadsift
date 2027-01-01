import { useId, useMemo } from "react";

import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import { FROM_COMMENTS_LABEL, KEY_POINTS_LABEL } from "../../../src/core/contract/reader-text.ts";
import { keyed } from "../base/keyed.ts";
import { languageOf } from "../base/language.ts";
import { TopicLink } from "../frame/TopicLink.tsx";
import type { SectionIds } from "./reader-sections.ts";
import { DIGEST_PENDING } from "./reader-text.ts";
import { Tags } from "./Tags.tsx";

const NO_TAGS: ReadonlyArray<string> = [];

export function ReaderFiled({
  topic,
  topicKey,
  tags = NO_TAGS,
}: Readonly<{
  topic: string | null;
  topicKey: string | null;
  tags: ReadonlyArray<string> | undefined;
}>) {
  if (topic === null && tags.length === 0) return null;

  return (
    <p className="rd-filed">
      {topic === null || topicKey === null ? null : <TopicLink name={topic} topicKey={topicKey} />}
      <Tags tags={tags} />
    </p>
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
