import type { BatchItem } from "drizzle-orm/batch";

type Statement = BatchItem<"sqlite">;

export type ResultOf = <Write extends Statement>(write: Write) => Write["_"]["result"];

export function resultsOf(
  writes: ReadonlyArray<Statement>,
  results: ReadonlyArray<unknown>,
): ResultOf {
  if (results.length < writes.length) {
    throw new Error(`A batch of ${writes.length} statements gave only ${results.length} results`);
  }

  function resultOf<Write extends Statement>(write: Write): Write["_"]["result"];
  function resultOf(write: Statement): Statement["_"]["result"] {
    const place = writes.indexOf(write);

    if (place === -1) throw new Error("This statement is not in the batch");

    return results[place];
  }

  return resultOf;
}
