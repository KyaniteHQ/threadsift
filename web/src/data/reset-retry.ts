import { within } from "../../../src/core/contract/deadline.ts";
import { pause } from "../../../src/core/contract/pause.ts";
import { NOT_YET } from "../base/reset-messages.ts";
import { activateOwnerKey, resetOwnerKey } from "./access-api.ts";
import type { KeyAttempt } from "./access-api.ts";

const SECRET_WAIT_MS = 30_000;
const SECRET_RETRY_MS = 1500;

type Answer = { readonly kind: string };

export type Outcome<Result> = Result | "stopped";

export type ResetOutcome = Outcome<KeyAttempt>;

interface Patience {
  readonly signal: AbortSignal;
  readonly patient: boolean;
  readonly waiting: () => void;
}

export interface ResetAttempt extends Patience {
  readonly code: string;
  readonly revokeTokens: boolean;
}

export interface ActivationAttempt extends Patience {
  readonly key: string;
}

interface Repeat<Result extends Answer> extends Patience {
  readonly send: (limit: AbortSignal) => Promise<Result>;
  readonly notYet: (kind: string) => boolean;
  readonly reportsLostAnswer: boolean;
}

async function repeatUntil<Result extends Answer>(
  attempt: Readonly<Repeat<Result>>,
  giveUpAt: number,
  last: Readonly<Result> | null,
): Promise<Outcome<Result>> {
  const { signal, patient, waiting, send, notYet, reportsLostAnswer } = attempt;
  const remaining = giveUpAt - Date.now();

  if (signal.aborted) return "stopped";

  if (last !== null && remaining <= 0) return last;

  const limit = patient ? within(signal, AbortSignal.timeout(remaining)) : signal;
  const result = await send(limit);

  if (signal.aborted) return "stopped";

  if (!patient) return result;

  if (!reportsLostAnswer && result.kind === "failed" && limit.aborted) return last ?? result;

  if (!notYet(result.kind) || Date.now() + SECRET_RETRY_MS >= giveUpAt) return result;

  waiting();
  await pause(SECRET_RETRY_MS, signal);

  return repeatUntil(attempt, giveUpAt, result);
}

export function resetWhenSaved(attempt: Readonly<ResetAttempt>): Promise<ResetOutcome> {
  const { code, revokeTokens, ...patience } = attempt;

  return repeatUntil(
    {
      ...patience,
      send: (limit) => resetOwnerKey(code, revokeTokens, limit),
      notYet: (kind) => NOT_YET.has(kind),
      reportsLostAnswer: false,
    },
    Date.now() + SECRET_WAIT_MS,
    null,
  );
}

export function activateWhenSaved(attempt: Readonly<ActivationAttempt>) {
  const { key, ...patience } = attempt;

  return repeatUntil(
    {
      ...patience,
      send: (limit) => activateOwnerKey(key, limit),
      notYet: (kind) => kind === "owner-key-changed",
      reportsLostAnswer: true,
    },
    Date.now() + SECRET_WAIT_MS,
    null,
  );
}
