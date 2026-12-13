import { KEPT_PASS_IDS } from "../../../core/contract/restore-check-contract.ts";
import type { Replaced } from "../../export/core/export-format.ts";

export interface Pass {
  readonly from: number;
  readonly bases: ReadonlyArray<number>;
  readonly size: number;
}

export function keptPasses(tasks: Replaced["tasks"]): ReadonlyArray<Pass> {
  const passes: Array<Pass> = [];
  let from = 0;
  let bases: Array<number> = [];
  let size = 0;

  tasks.forEach(({ kept }, at) => {
    if (size + kept > KEPT_PASS_IDS) {
      passes.push({ from, bases, size });
      from = at;
      bases = [];
      size = 0;
    }

    bases.push(size);
    size += kept;
  });

  return size > 0 ? [...passes, { from, bases, size }] : passes;
}

export function bitsOf(pass: Pass | undefined, held: string): Uint8Array {
  const size = Math.ceil((pass?.size ?? 0) / 8);

  return held.length === size * 2 ? Uint8Array.fromHex(held) : new Uint8Array(size);
}

function setBits(byte: number): number {
  return byte === 0 ? 0 : (byte & 1) + setBits(byte >> 1);
}

export function countedBits(bits: Uint8Array): number {
  return bits.reduce((count, byte) => count + setBits(byte), 0);
}
