import { groupedNumber } from "../../../src/core/contract/format.ts";
import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import { keyed } from "../base/keyed.ts";
import { ageLabel } from "../base/saved-label.ts";
import { GITHUB_TOPICS_LABEL, REPOSITORY_LABELS } from "./reader-text.ts";

export function RepositoryBlock({
  repository: { description, stars, language, license, pushedAt, topics },
  now,
}: Readonly<{
  repository: NonNullable<ItemDetail["repository"]>;
  now: number;
}>) {
  const facts = [
    { name: REPOSITORY_LABELS.stars, value: groupedNumber(stars) },
    { name: REPOSITORY_LABELS.language, value: language },
    { name: REPOSITORY_LABELS.license, value: license },
    { name: REPOSITORY_LABELS.pushedAt, value: pushedAt === null ? null : ageLabel(pushedAt, now) },
  ];

  return (
    <div className="mt-12 grid gap-4 wrap-anywhere first:mt-0">
      {description === null ? null : (
        <p dir="auto" className="font-read text-points leading-ui">
          {description}
        </p>
      )}
      <dl className="flex flex-wrap gap-x-8 gap-y-3">
        {facts.map(({ name, value }) =>
          value === null ? null : (
            <div key={name}>
              <dt className="text-meta text-muted">{name}</dt>
              <dd className="text-body">{value}</dd>
            </div>
          ),
        )}
      </dl>
      {topics.length === 0 ? null : (
        <ul
          role="list"
          className="flex flex-wrap gap-x-5 gap-y-1 text-meta text-muted"
          aria-label={GITHUB_TOPICS_LABEL}
        >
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
