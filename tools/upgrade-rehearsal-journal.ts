import type { Finding } from "./upgrade-rehearsal-checks.ts";

export interface Entry {
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
}

export interface Journal {
  readonly add: (entry: Entry) => void;
  readonly list: () => ReadonlyArray<Entry>;
}

export function newJournal(): Journal {
  const entries: Array<Entry> = [];

  return {
    add: (entry) => {
      entries.push(entry);
    },
    list: () => [...entries],
  };
}

export function noted(journal: Journal, name: string, detail: string): void {
  journal.add({ name, ok: true, detail });
}

export function checked(
  journal: Journal,
  name: string,
  findings: ReadonlyArray<Finding>,
  detail: string,
): void {
  const problems = findings.map(({ code, detail: why }) => `${code}: ${why}`).join("; ");

  journal.add({
    name,
    ok: findings.length === 0,
    detail: findings.length === 0 ? detail : `${detail} | ${problems}`,
  });
}

export class Stopped extends Error {}

export function gated(
  journal: Journal,
  name: string,
  findings: ReadonlyArray<Finding>,
  detail: string,
): void {
  checked(journal, name, findings, detail);

  if (findings.length > 0) {
    throw new Stopped(`${name} failed, so the rehearsal stopped before its next write`);
  }
}

export function refused(
  journal: Journal,
  name: string,
  findings: ReadonlyArray<Finding>,
  code: string,
): void {
  const found = findings.some((finding) => finding.code === code);

  journal.add({
    name,
    ok: found,
    detail: found
      ? `refused with ${code}`
      : `expected ${code}, got ${findings.map((finding) => finding.code).join(",") || "no finding"}`,
  });
}

export function failures(journal: Journal): ReadonlyArray<Entry> {
  return journal.list().filter((entry) => !entry.ok);
}

export interface Archives {
  readonly old: string;
  readonly pre: string;
  readonly candidate: string;
}

export interface Context {
  readonly work: string;
  readonly archives: Archives;
  readonly revisions: Archives;
  readonly items: number;
  readonly journal: Journal;
}
