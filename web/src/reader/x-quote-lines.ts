import { unitIndexAt } from "../../../src/core/contract/code-points.ts";
import type { HastNode } from "../../../src/core/contract/text-projection.ts";
import type { QuoteChain } from "../../../src/core/contract/x-post-contract.ts";

export type QuoteLines = Readonly<ReadonlyMap<number, QuoteChain[number]>>;

export function quoteLines(postText: string | null, chain: QuoteChain): QuoteLines {
  return new Map(
    chain.flatMap((quoted) => {
      const line = unitIndexAt(postText ?? "", quoted.start);

      return line === null ? [] : [[line, quoted] as const];
    }),
  );
}

function lineStartOf(node: Readonly<HastNode>): number | null {
  const start = node.position?.start;

  return start?.offset === undefined ? null : start.offset - (start.column - 1);
}

export function quoteAt(quotes: QuoteLines | null | undefined, node: Readonly<HastNode>) {
  const start = lineStartOf(node);

  return start === null ? undefined : quotes?.get(start);
}
