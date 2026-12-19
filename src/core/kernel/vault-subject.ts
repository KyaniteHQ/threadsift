import { isLogMonth } from "./vault-log-month.ts";
import type { LogMonth } from "./vault-log-month.ts";

export const VAULT_KINDS = ["item", "topic", "index", "log", "log-month"] as const;
export type VaultKind = (typeof VAULT_KINDS)[number];

export type VaultSubject =
  | Readonly<{ kind: "item"; item: number }>
  | Readonly<{ kind: "topic"; topic: number }>
  | Readonly<{ kind: "index" }>
  | Readonly<{ kind: "log" }>
  | Readonly<{ kind: "log-month"; month: LogMonth }>;

type StoredSubject = Readonly<{ kind: VaultKind; subjectKey: number }>;

const SINGLETON_KEY = 0;

export function subjectOf({ kind, subjectKey }: StoredSubject): VaultSubject {
  switch (kind) {
    case "item":
      return { kind, item: subjectKey };
    case "topic":
      return { kind, topic: subjectKey };
    case "index":
    case "log":
      return { kind };
    case "log-month":
      if (!isLogMonth(subjectKey)) throw new RangeError("A stored log month is not a month");
      return { kind, month: subjectKey };
    default:
      return kind satisfies never;
  }
}

export function keyOf(subject: VaultSubject): number {
  switch (subject.kind) {
    case "item":
      return subject.item;
    case "topic":
      return subject.topic;
    case "index":
    case "log":
      return SINGLETON_KEY;
    case "log-month":
      return subject.month;
    default:
      return subject satisfies never;
  }
}
