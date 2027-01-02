import { useEffect, useMemo, useState } from "react";

import { codePointCount } from "../../../src/core/contract/code-points.ts";
import type { ExactQuote, exactQuotes } from "../../../src/core/contract/exact-quotes.ts";
import type { Highlight } from "../../../src/core/contract/highlight-contract.ts";
import type { Source } from "../../../src/core/contract/item-contract.ts";
import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { once } from "../base/module-unavailable.ts";

interface Quoting {
  readonly exactQuotes: typeof exactQuotes;
}

let loaded: Quoting | null = null;

const load = once(async () => {
  loaded = await import("../../../src/core/contract/exact-quotes.ts");

  return loaded;
});

const AS_SAVED: ExactQuote = (_commentId, shown) => shown;

export function useExactQuotes(
  source: Source,
  { postText, comments: { nodes } }: Readonly<Pick<ItemDetail, "postText" | "comments">>,
): ExactQuote {
  const [quoting, setQuoting] = useState(loaded);

  const wanted = useMemo(
    () =>
      (source !== "x" && postText?.includes("$") === true) ||
      nodes.some((node) => node.kind === "comment" && node.body.includes("$")),
    [source, postText, nodes],
  );

  useEffect(() => {
    if (wanted && quoting === null) void load().then(setQuoting, NOTHING);
  }, [wanted, quoting]);

  return useMemo(
    () => quoting?.exactQuotes({ source, postText, comments: nodes }) ?? AS_SAVED,
    [quoting, source, postText, nodes],
  );
}

export function exactSelector(exactQuote: ExactQuote, highlight: Readonly<Highlight>) {
  const { target, selector } = highlight;
  const { exact, prefix, suffix } = selector;
  const commentId = target.kind === "post" ? null : target.commentId;
  const from = (offset: number) =>
    highlight.status === "attached" ? highlight.start + offset : null;

  return {
    exact: exactQuote(commentId, exact, from(0)),
    prefix: exactQuote(commentId, prefix, from(-codePointCount(prefix))),
    suffix: exactQuote(commentId, suffix, from(codePointCount(exact))),
  };
}
