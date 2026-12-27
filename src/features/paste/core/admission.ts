import { isRefusedLink } from "../../../core/contract/links.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { whileOpen } from "../../../core/library-hold/restore-hold.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import { withinBudget } from "../../access/core/agent-token-budget.ts";
import type { Budgeted } from "../../access/core/agent-token-budget.ts";
import type { Caller } from "../../access/core/caller.ts";
import type { Refused } from "./paste-outcome.ts";

export type OwnerCaller = Extract<Caller, { readonly kind: "owner" }>;

const REFUSED: Refused = { kind: "refused" };

export function admitted<Result>(
  ports: Ports,
  caller: Readonly<OwnerCaller>,
  urls: ReadonlyArray<string>,
  run: () => Promise<Result>,
): Promise<Result | Closed>;
export function admitted<Result>(
  ports: Ports,
  caller: Readonly<Caller>,
  urls: ReadonlyArray<string>,
  run: () => Promise<Result>,
): Promise<Budgeted<Result> | Closed>;
export function admitted<Result>(
  ports: Ports,
  caller: Readonly<Caller>,
  urls: ReadonlyArray<string>,
  run: () => Promise<Result>,
): Promise<Budgeted<Result> | Closed> {
  return whileOpen(() => withinBudget(ports, caller, urls, run));
}

export function refusedHost(absoluteUrl: string): Refused | null {
  return isRefusedLink(absoluteUrl) ? REFUSED : null;
}
