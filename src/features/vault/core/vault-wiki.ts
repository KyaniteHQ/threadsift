import { utf8Length } from "../../../core/contract/encoding.ts";
import { VAULT_FILE_BYTES } from "../../../core/contract/vault-contract.ts";
import { VaultNoteFailure } from "../../../core/contract/vault-note-failure.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { VaultFile } from "../../../core/kernel/vault-target.ts";
import type { LogMonth } from "../../../core/schema/vault-log-month.ts";
import type { VaultSubject } from "../../../core/schema/vault-subject.ts";
import { logLines, logMonthLines } from "./vault-wiki-log.ts";
import { indexLines, topicLines } from "./vault-wiki-topics.ts";

type WikiSubject = Exclude<VaultSubject, Readonly<{ kind: "item" }>>;

type LoadMonths = () => Promise<ReadonlyArray<LogMonth>>;

function wikiLines(db: Database, subject: WikiSubject, months: LoadMonths): AsyncGenerator<string> {
  switch (subject.kind) {
    case "topic":
      return topicLines(db, subject.topic);
    case "index":
      return indexLines(db);
    case "log":
      return logLines(months);
    case "log-month":
      return logMonthLines(db, subject.month);
    default:
      return subject satisfies never;
  }
}

type WikiContent =
  | Omit<Extract<VaultFile, { kind: "memory" }>, "path">
  | Readonly<{ kind: "missing" }>;

export async function vaultWikiContent(
  db: Database,
  subject: WikiSubject,
  signal: AbortSignal,
  months: LoadMonths,
): Promise<WikiContent> {
  let bytes = 0;
  const parts: Array<string> = [];

  for await (const line of wikiLines(db, subject, months)) {
    signal.throwIfAborted();
    bytes += utf8Length(line);
    if (bytes > VAULT_FILE_BYTES) throw new VaultNoteFailure("file-too-large");
    parts.push(line);
  }

  return bytes === 0
    ? { kind: "missing" }
    : { kind: "memory", bytes: new TextEncoder().encode(parts.join("")) };
}
