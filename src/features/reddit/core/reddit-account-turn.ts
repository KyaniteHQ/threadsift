import { holding } from "../../../core/jobs/job-rows.ts";
import { guardHolds } from "../../../core/kernel/guards.ts";
import { settledInOrder } from "../../../core/kernel/in-order.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { holdsNoThread } from "../../item/core/address-conditions.ts";
import type { HeldAccount } from "./reddit-account-fetch.ts";
import { resumeAt, takeTurn } from "./reddit-account-queue.ts";
import type { TurnRun } from "./reddit-account-queue.ts";
import { accountRow } from "./reddit-account-states.ts";
import { openedSession } from "./reddit-account.ts";

export type AccountTurn =
  | { readonly kind: "unused" }
  | { readonly kind: "waiting"; readonly until: number }
  | { readonly kind: "held"; readonly held: HeldAccount };

export async function accountTurn(
  ports: Readonly<Pick<Ports, "db" | "secrets">>,
  run: Readonly<TurnRun & { itemId: number }>,
): Promise<AccountTurn> {
  const { db, secrets } = ports;
  const [row, noThread] = await settledInOrder([accountRow(db), holdsNoThread(db, run.itemId)]);

  if (row?.state !== "connected" || secrets === null) return { kind: "unused" };

  if ((await openedSession(secrets, row)) === null) return { kind: "unused" };

  if (!noThread) return { kind: "unused" };

  const now = Date.now();
  const claim = {
    id: run.id,
    attempts: run.attempts,
    attemptGeneration: run.attemptGeneration,
    attemptSupplied: run.attemptSupplied,
  };
  const taken = await takeTurn(db, claim, now);

  if (taken === null) {
    if (!(await guardHolds(db, holding(claim)))) return { kind: "unused" };

    const current = await accountRow(db);

    return current?.state === "connected"
      ? { kind: "waiting", until: resumeAt(current, now) }
      : { kind: "unused" };
  }

  const session = await openedSession(secrets, taken);

  return session === null
    ? { kind: "unused" }
    : {
        kind: "held",
        held: {
          run: claim,
          session,
          sealedSession: taken.sealedSession,
          lastRequestAt: taken.lastRequestAt,
        },
      };
}
