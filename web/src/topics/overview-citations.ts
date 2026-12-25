import {
  citationId,
  overviewLines,
  overviewTokens,
} from "../../../src/core/contract/topic-overview-contract.ts";

const WORD = /[\p{L}\p{N}]/u;

function repeatFinder() {
  let following: ReadonlySet<number> = new Set();
  let own = new Set<number>();

  return (token: string): boolean => {
    const id = citationId(token);

    if (id !== null) {
      const repeated = following.has(id) || own.has(id);
      own.add(id);

      return repeated;
    }

    if (WORD.test(token)) {
      following = own;
      own = new Set();
    }

    return false;
  };
}

export function shownOverview(text: string): ReadonlyArray<string> {
  const isRepeat = repeatFinder();

  return overviewLines(text)
    .toReversed()
    .map((line) =>
      overviewTokens(line)
        .toReversed()
        .filter((token) => !isRepeat(token))
        .toReversed()
        .join(""),
    )
    .toReversed();
}
