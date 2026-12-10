import { within } from "../../src/core/contract/deadline.ts";
import { resetOwnerKey } from "./access-api.ts";
import type { KeyAttempt } from "./access-api.ts";
import { NOT_YET } from "./reset-messages.ts";

export const SECRET_WAIT_MS = 30_000;
const SECRET_RETRY_MS = 1500;

export type ResetOutcome = KeyAttempt | "stopped";

export interface ResetAttempt {
  readonly code: string;
  readonly revokeTokens: boolean;
  readonly signal: AbortSignal;
  readonly patient: boolean;
  readonly waiting: () => void;
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resume) => {
    const timer = setTimeout(resume, ms);

    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resume();
      },
      { once: true },
    );
  });
}

async function resetUntil(
  attempt: Readonly<ResetAttempt>,
  giveUpAt: number,
  last: KeyAttempt | null,
): Promise<ResetOutcome> {
  const { code, revokeTokens, signal, patient, waiting } = attempt;
  const remaining = giveUpAt - Date.now();

  if (signal.aborted) return "stopped";

  if (last !== null && remaining <= 0) return last;

  const limit = patient ? within(signal, AbortSignal.timeout(remaining)) : signal;
  const result = await resetOwnerKey(code, revokeTokens, limit);

  if (signal.aborted) return "stopped";

  if (!patient) return result;

  if (result.kind === "failed" && limit.aborted) return last ?? result;

  if (!NOT_YET.has(result.kind) || Date.now() + SECRET_RETRY_MS >= giveUpAt) return result;

  waiting();
  await pause(SECRET_RETRY_MS, signal);

  return resetUntil(attempt, giveUpAt, result);
}

export function resetWhenSaved(attempt: Readonly<ResetAttempt>): Promise<ResetOutcome> {
  return resetUntil(attempt, Date.now() + SECRET_WAIT_MS, null);
}
