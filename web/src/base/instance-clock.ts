import { NOW_HEADER } from "../../../src/core/contract/access-contract.ts";
import { WholeCount } from "../../../src/core/contract/whole-count.ts";

let ahead: number | null = null;

export function hearInstanceTime(headers: Pick<Headers, "get">): void {
  const text = headers.get(NOW_HEADER);
  const instance = WholeCount.safeParse(text === null ? null : Number(text));

  if (instance.success) ahead = instance.data - performance.now();
}

export function instanceNow(): number | null {
  return ahead === null ? null : performance.now() + ahead;
}
