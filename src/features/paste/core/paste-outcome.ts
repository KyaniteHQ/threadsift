import type { PageRefusal } from "../../../core/contract/supplied-page.ts";
import type { WaitingState } from "../../../core/contract/waiting-contract.ts";

export interface Refused {
  readonly kind: "refused";
}

export interface Invalid<Field extends string> {
  readonly kind: "invalid";
  readonly field: Field;
  readonly reason: string;
  readonly code?: PageRefusal;
}

export interface TooLarge<Field extends string> {
  readonly kind: "too-large";
  readonly field: Field;
}

export interface Unsaved {
  readonly kind: "unsaved";
  readonly state: WaitingState;
}

export interface Overtaken {
  readonly kind: "overtaken";
}
