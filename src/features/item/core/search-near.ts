import { and, between, desc, gte, lt, sql } from "drizzle-orm";

import { codePointCount } from "../../../core/contract/code-points.ts";
import { termWords } from "../../../core/contract/search-terms.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { wordQuery } from "./search-rank.ts";
import type { Wanted } from "./search-rank.ts";

const CLOSE_WORDS_MAX = 8;
const CANDIDATES_MAX = 300;
const REPAIRS_MAX = 5;
const LONGER_BY_MAX = 6;
const ONE_ERROR_FROM = 4;
const TWO_ERRORS_FROM = 8;
const LONGER_WORD_COST = 0.5;
const LAST_CODE_POINT = "\u{10FFFF}";

interface HeldWord {
  readonly word: string;
  readonly parts: number;
}

function errorsAllowed(term: string): number {
  const length = codePointCount(term);

  if (length < ONE_ERROR_FROM || termWords(term).length > 1) return 0;

  return length < TWO_ERRORS_FROM ? 1 : 2;
}

function errorsBetween(typed: ReadonlyArray<string>, held: ReadonlyArray<string>): number {
  let swapped: ReadonlyArray<number> = [];
  let above: ReadonlyArray<number> = Array.from({ length: held.length + 1 }, (_, at) => at);

  for (const [row, letter] of typed.entries()) {
    const current = [row + 1];

    for (const [column, other] of held.entries()) {
      const changed = (above[column] ?? 0) + (letter === other ? 0 : 1);
      const added = Math.min(above[column + 1] ?? 0, current[column] ?? 0) + 1;
      const swap =
        column > 0 && row > 0 && letter === held[column - 1] && typed[row - 1] === other
          ? (swapped[column - 1] ?? 0) + 1
          : Infinity;

      current.push(Math.min(changed, added, swap));
    }

    swapped = above;
    above = current;
  }

  return above.at(-1) ?? 0;
}

function repairs(term: string, held: ReadonlyArray<HeldWord>): ReadonlyArray<string> {
  const typed = Array.from(term);
  const most = errorsAllowed(term);
  const near = held
    .flatMap(({ word, parts }) => {
      const letters = Array.from(word);
      const start = errorsBetween(typed, letters.slice(0, typed.length)) + LONGER_WORD_COST;
      const cost = Math.min(errorsBetween(typed, letters), start);

      return cost <= most ? [{ word, parts, cost }] : [];
    })
    .toSorted((one, other) => one.cost - other.cost || other.parts - one.parts);
  const closest = near[0]?.cost ?? 0;

  return near
    .slice(0, REPAIRS_MAX)
    .flatMap(({ word, cost }) => (cost <= closest + LONGER_WORD_COST ? [word] : []));
}

export function heldWords(db: Database, terms: ReadonlyArray<string>) {
  const queries = JSON.stringify(terms.slice(0, CLOSE_WORDS_MAX).map((term) => wordQuery(term)));

  return db
    .select({ at: sql<number>`wanted.key` })
    .from(sql`json_each(${queries}) as wanted`)
    .where(sql`exists (select 1 from search_words where search_words match wanted.value)`);
}

function candidateQuery(db: Database, term: string) {
  const [first = "", second = ""] = term;
  const word = sql<string>`search_vocab.term`;
  const parts = sql<number>`search_vocab.doc`;
  const length = codePointCount(term);
  const errors = errorsAllowed(term);

  return db
    .select({ word, parts })
    .from(sql`search_vocab`)
    .where(
      and(
        gte(word, first),
        lt(word, first + LAST_CODE_POINT),
        between(sql`length(${word})`, length - errors, length + errors + LONGER_BY_MAX),
      ),
    )
    .orderBy(desc(sql`substr(${word}, 1, 2) = ${first + second}`), desc(parts), word)
    .limit(CANDIDATES_MAX);
}

async function repairsOf(
  db: Database,
  terms: ReadonlyArray<string>,
): Promise<ReadonlyMap<string, ReadonlyArray<string>>> {
  const [first, ...others] = terms.map((term) => candidateQuery(db, term));

  if (first === undefined) return new Map();

  const candidates = await db.batch([first, ...others]);

  return new Map(terms.map((term, at) => [term, repairs(term, candidates[at] ?? [])]));
}

export async function closeWords(
  db: Database,
  typed: ReadonlyArray<string>,
  heldAt: Awaited<ReturnType<typeof heldWords>>,
): Promise<Wanted | null> {
  const terms = typed.slice(0, CLOSE_WORDS_MAX);
  const held = new Set(heldAt.map(({ at }) => at));
  const repaired = await repairsOf(
    db,
    terms.filter((term, at) => !held.has(at) && errorsAllowed(term) > 0),
  );
  const looked = terms.map((term) => {
    const near = repaired.get(term) ?? [];

    return near.length === 0 ? [term] : near;
  });

  if (terms.length === 1 && looked[0]?.[0] === terms[0]) return null;

  return {
    words: looked.flat(),
    queries: looked.map((words) => words.map((word) => wordQuery(word)).join(" OR ")),
    least: Math.ceil(terms.length / 2),
  };
}
