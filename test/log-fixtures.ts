import { LogPageSchema } from "../src/core/contract/log-contract.ts";
import type { LogEntry } from "../src/core/contract/log-contract.ts";
import type { Instance } from "./instance.ts";

function lineOf(entry: Readonly<LogEntry>): string {
  switch (entry.action) {
    case "ingest":
    case "digest":
      return `${entry.action} | ${entry.item.title} | topic: ${entry.topic.name} | tags: ${entry.tags.join(", ")}`;
    case "topic":
      return `topic | ${entry.topic.name}`;
    case "overview":
      return `overview | ${entry.topic.name} | ${String(entry.added)} added, ${String(entry.removed)} removed`;
    case "related":
      return `related | ${entry.item.title} | ${String(entry.picks)} picks`;
    case "merge":
      return `merge | tag: ${entry.from} into ${entry.into} | ${String(entry.items)} Items`;
    case "merge-topic":
      return `merge | topic: ${entry.from} into ${entry.into} | ${String(entry.items)} Items`;
    case "vault-file-skipped":
    case "vault-file-conflict":
      return `${entry.action} | ${entry.path}`;
    default:
      return entry satisfies never;
  }
}

export async function lines(instance: Instance): Promise<Array<string>> {
  const { entries } = await instance.read("GET", "/api/log", LogPageSchema);

  return entries.map((entry) => lineOf(entry));
}

export function entryCount(instance: Instance, action: string): number {
  return instance.database.count("select count(*) as n from log_entries where action = ?", action);
}
