import { NOW_HEADER } from "../../../src/core/contract/access-contract.ts";
import { CanonicalNumberTextSchema } from "../../../src/core/contract/canonical-number.ts";

let ahead: number | null = null;

export function hearInstanceTime(headers: Pick<Headers, "get">): void {
  const instance = CanonicalNumberTextSchema.safeParse(headers.get(NOW_HEADER));

  if (instance.success) ahead = instance.data - performance.now();
}

export function instanceNow(): number | null {
  return ahead === null ? null : performance.now() + ahead;
}
