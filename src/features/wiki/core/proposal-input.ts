import { asc, count, eq, gt } from "drizzle-orm";

import { fitsAiInput } from "../../../core/contract/ai-contract.ts";
import type { MergeKind } from "../../../core/contract/proposal-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { MERGE } from "./merge-kinds.ts";
import { candidatePairs, disjointPairs, pairKey } from "./proposal-candidates.ts";
import type { Candidate, CandidatePair } from "./proposal-candidates.ts";
import type { SentPair, SentSubject } from "./proposal-sent.ts";

const SUBJECT_PAGE = 1000;

type NamedCandidate = Candidate & { readonly name: string };

async function allPages(
  readPage: (after: number) => Promise<ReadonlyArray<NamedCandidate>>,
  after = 0,
): Promise<ReadonlyArray<NamedCandidate>> {
  const page = await readPage(after);
  const last = page.at(-1);

  if (last === undefined || page.length < SUBJECT_PAGE) return page;

  return [...page, ...(await allPages(readPage, last.id))];
}

function usedSubjects(db: Database, kind: MergeKind): Promise<ReadonlyArray<NamedCandidate>> {
  const { table, itemLink } = MERGE[kind];

  return allPages((after) =>
    db
      .select({ id: table.id, key: table.key, name: table.name, items: count(itemLink.item) })
      .from(table)
      .innerJoin(itemLink.entry.table, eq(itemLink.entry, table.id))
      .where(gt(table.id, after))
      .groupBy(table.id)
      .orderBy(asc(table.id))
      .limit(SUBJECT_PAGE),
  );
}

async function knownPairs(db: Database, kind: MergeKind): Promise<ReadonlySet<string>> {
  const { subject, from, into, declined } = MERGE[kind];

  const [proposed, refused] = await db.batch([
    db.select({ low: from, high: into }).from(subject),
    db.select({ low: declined.lowId, high: declined.highId }).from(declined),
  ]);

  return new Set([...proposed, ...refused].map(({ low, high }) => pairKey(low, high)));
}

function proposalsJson(pairs: ReadonlyArray<Readonly<SentPair>>): string {
  return JSON.stringify({ pairs: pairs.map(({ low, high }) => [low, high]) });
}

export function proposalsInput(pairs: ReadonlyArray<Readonly<SentPair>>) {
  const sent: Array<Readonly<SentPair>> = [];

  for (const pair of pairs) {
    if (fitsAiInput(proposalsJson([...sent, pair]))) sent.push(pair);
  }

  return { input: proposalsJson(sent), sent };
}

function sentPair(
  { low, high }: Readonly<CandidatePair>,
  named: Readonly<ReadonlyMap<number, SentSubject>>,
): SentPair | null {
  const first = named.get(low);
  const second = named.get(high);

  return first === undefined || second === undefined ? null : { low: first, high: second };
}

export async function readProposalPairs(
  db: Database,
  kind: MergeKind,
): Promise<ReadonlyArray<SentPair>> {
  const [all, known] = await Promise.all([usedSubjects(db, kind), knownPairs(db, kind)]);
  const chosen = disjointPairs(candidatePairs(all, known));
  const ids = chosen.flatMap(({ low, high }) => [low, high]);

  if (ids.length === 0) return [];

  const { of, subject } = MERGE[kind].names;
  const names = await of(db, ids);

  const named = new Map<number, SentSubject>(
    all
      .filter(({ id }) => ids.includes(id))
      .map(({ id, name, items: used }) => [
        id,
        subject({ id, name, items: used }, names.get(id) ?? []),
      ]),
  );

  return chosen.flatMap((pair) => sentPair(pair, named) ?? []);
}
