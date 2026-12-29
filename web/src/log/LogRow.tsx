import { memo } from "react";
import type { ReactNode } from "react";

import { itemPath } from "../../../src/core/contract/item-path.ts";
import type { LogEntry } from "../../../src/core/contract/log-contract.ts";
import { LOG_CHANGES, mergeLabel } from "../base/log-text.ts";
import { TopicLink } from "../frame/TopicLink.tsx";
import { InternalLink } from "../kit/InternalLink.tsx";

const FOCUS_CLASS = "lg-focus";

export const ROW_FOCUS = `.rl-open, .${FOCUS_CLASS}`;

function Plain({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <span className={FOCUS_CLASS} tabIndex={-1}>
      {children}
    </span>
  );
}

function Subject({ entry }: Readonly<{ entry: LogEntry }>) {
  switch (entry.action) {
    case "ingest":
    case "digest":
    case "related":
      return (
        <InternalLink className="rl-open" to={itemPath(entry.item.id)}>
          <bdi dir="auto">{entry.item.title}</bdi>
        </InternalLink>
      );
    case "topic":
    case "overview":
      return <TopicLink className="rl-open" name={entry.topic.name} topicKey={entry.topic.key} />;
    case "merge":
    case "merge-topic":
      return (
        <Plain>
          <bdi dir="auto">{mergeLabel(entry.from, entry.into)}</bdi>
        </Plain>
      );
    case "vault-file-skipped":
    case "vault-file-conflict":
      return (
        <Plain>
          <code>{entry.path}</code>
        </Plain>
      );
    default:
      return entry satisfies never;
  }
}

export const LogRow = memo(function LogRow({ entry }: Readonly<{ entry: LogEntry }>) {
  return (
    <li className="rl-row lg-row">
      <span className="lg-change">{LOG_CHANGES[entry.action]}</span>
      <Subject entry={entry} />
    </li>
  );
});
