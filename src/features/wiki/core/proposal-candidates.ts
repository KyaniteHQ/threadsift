export const MERGE_PAIRS_PER_RUN = 20;

const TAGS_PER_LOOSE_KEY = 4 * MERGE_PAIRS_PER_RUN;

export interface Candidate {
  readonly id: number;
  readonly key: string;
  readonly items: number;
}

export interface CandidatePair {
  readonly low: number;
  readonly high: number;
  readonly weight: number;
}

const NOT_ALPHANUMERIC = /[^\p{L}\p{N}]+/gu;

const WORD_SEPARATOR = /[^\p{L}\p{N}]+/u;

const MIN_STEM = 3;

const MIN_INITIALISM = 2;

function looseKey(key: string): string {
  const letters = key.replaceAll(NOT_ALPHANUMERIC, "");
  const characters = Array.from(letters);

  return characters.length - 1 >= MIN_STEM && characters.at(-1) === "s"
    ? characters.slice(0, -1).join("")
    : letters;
}

function initialism(key: string): string | null {
  const words = key.split(WORD_SEPARATOR).filter((word) => word !== "");

  if (words.length < 2) return null;

  return words.map((word) => Array.from(word)[0]).join("");
}

export function pairKey(first: number, second: number): string {
  return first < second
    ? `${String(first)}:${String(second)}`
    : `${String(second)}:${String(first)}`;
}

function orderedPair(first: Readonly<Candidate>, second: Readonly<Candidate>): CandidatePair {
  const [low, high] = first.id < second.id ? [first, second] : [second, first];

  return { low: low.id, high: high.id, weight: first.items + second.items };
}

function byItemsThenId(first: Readonly<Candidate>, second: Readonly<Candidate>): number {
  return second.items - first.items || first.id - second.id;
}

function byLooseKey(tags: ReadonlyArray<Readonly<Candidate>>) {
  const groups = new Map<string, Array<Candidate>>();

  for (const tag of tags.toSorted(byItemsThenId)) {
    const loose = looseKey(tag.key);

    if (loose === "") continue;

    const group = groups.get(loose);

    if (group === undefined) groups.set(loose, [tag]);
    else if (group.length < TAGS_PER_LOOSE_KEY) group.push(tag);
  }

  return groups;
}

function* sameKeyPairs(groups: Readonly<ReadonlyMap<string, ReadonlyArray<Readonly<Candidate>>>>) {
  for (const group of groups.values()) {
    for (const [index, first] of group.entries()) {
      for (const second of group.slice(index + 1)) yield orderedPair(first, second);
    }
  }
}

function* initialismPairs(
  tags: ReadonlyArray<Readonly<Candidate>>,
  groups: Readonly<ReadonlyMap<string, ReadonlyArray<Readonly<Candidate>>>>,
) {
  for (const tag of tags) {
    const letters = initialism(tag.key);

    if (letters !== null && Array.from(letters).length >= MIN_INITIALISM) {
      for (const other of groups.get(letters) ?? []) {
        if (other.id !== tag.id) yield orderedPair(tag, other);
      }
    }
  }
}

function byWeightThenIds(first: Readonly<CandidatePair>, second: Readonly<CandidatePair>): number {
  return second.weight - first.weight || first.low - second.low || first.high - second.high;
}

export function candidatePairs(
  tags: ReadonlyArray<Readonly<Candidate>>,
  known: Readonly<ReadonlySet<string>>,
): ReadonlyArray<CandidatePair> {
  const used = tags.filter(({ items }) => items > 0);
  const groups = byLooseKey(used);
  const found = new Map<string, CandidatePair>();

  for (const pair of [...sameKeyPairs(groups), ...initialismPairs(used, groups)]) {
    const key = pairKey(pair.low, pair.high);

    if (!known.has(key)) found.set(key, pair);
  }

  return [...found.values()].toSorted(byWeightThenIds);
}

export function disjointPairs(
  pairs: ReadonlyArray<Readonly<CandidatePair>>,
): ReadonlyArray<CandidatePair> {
  const taken = new Set<number>();
  const chosen: Array<CandidatePair> = [];

  for (const pair of pairs) {
    if (chosen.length < MERGE_PAIRS_PER_RUN && !taken.has(pair.low) && !taken.has(pair.high)) {
      taken.add(pair.low);
      taken.add(pair.high);
      chosen.push(pair);
    }
  }

  return chosen;
}
