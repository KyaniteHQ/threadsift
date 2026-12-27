import type { XReply } from "../../../core/contract/x-wire.ts";

export function order<Value extends bigint | number>(first: Value, second: Value): number {
  if (first === second) return 0;

  return first < second ? -1 : 1;
}

export function idOrder({ id: first }: Readonly<XReply>, { id: second }: Readonly<XReply>): number {
  return order(BigInt(first), BigInt(second));
}

export function hasPossibleParent({ id, parentId }: Readonly<XReply>, rootId: string): boolean {
  const parent = BigInt(parentId);

  return parent >= BigInt(rootId) && parent < BigInt(id);
}
