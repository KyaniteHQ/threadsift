import { groupedNumber } from "../../../src/core/contract/format.ts";
import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import { keyed } from "../base/keyed.ts";
import { ageLabel } from "../base/saved-label.ts";
import { GITHUB_TOPICS_LABEL, REPOSITORY_LABELS } from "../data/reader-text.ts";
import { DescriptionRow } from "./DescriptionRow.tsx";

export function RepositoryBlock({
  repository: { description, stars, language, license, pushedAt, topics },
  now,
}: Readonly<{
  repository: NonNullable<ItemDetail["repository"]>;
  now: number;
}>) {
  return (
    <div className="repo">
      {description === null ? null : <p dir="auto">{description}</p>}
      <dl className="repo-stats">
        <DescriptionRow name={REPOSITORY_LABELS.stars} value={groupedNumber(stars)} />
        {language === null ? null : (
          <DescriptionRow name={REPOSITORY_LABELS.language} value={language} />
        )}
        {license === null ? null : (
          <DescriptionRow name={REPOSITORY_LABELS.license} value={license} />
        )}
        {pushedAt === null ? null : (
          <DescriptionRow name={REPOSITORY_LABELS.pushedAt} value={ageLabel(pushedAt, now)} />
        )}
      </dl>
      {topics.length === 0 ? null : (
        <ul role="list" className="repo-topics" aria-label={GITHUB_TOPICS_LABEL}>
          {keyed(topics).map(({ key, text }) => (
            <li key={key} dir="auto">
              {text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
