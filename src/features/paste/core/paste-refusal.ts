import type { z } from "zod";

import { BUDGET_SPENT } from "../../../core/contract/agent-token-contract.ts";
import type { BudgetSpent } from "../../../core/contract/agent-token-contract.ts";
import {
  UNKNOWN_TOKEN_REFUSAL,
  codedRefusal,
  scopeRefusal,
} from "../../../core/contract/error-wire.ts";
import type {
  BudgetRefusalSchema,
  CodedRefusal,
  ScopeRefusal,
  UnavailableResponseSchema,
} from "../../../core/contract/error-wire.ts";
import { byteSize } from "../../../core/contract/format.ts";
import { THREAD_CONTENT_BYTES } from "../../../core/contract/limits.ts";
import { PASTE_RESTORING_REFUSAL } from "../../../core/contract/restore-contract.ts";
import type { SaveOvertakenSchema, SaveWaitingSchema } from "../../../core/contract/save-wire.ts";
import { PAGE_BYTES } from "../../../core/contract/supplied-page.ts";
import type { PageRefusal } from "../../../core/contract/supplied-page.ts";
import { isTriedAgain } from "../../../core/contract/waiting-contract.ts";
import type { TRIED_AGAIN, WaitingState } from "../../../core/contract/waiting-contract.ts";
import { WAITING_TRIED_HOURS } from "../../../core/contract/waiting-tries-span.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import { retryAfterSeconds } from "../../access/core/agent-token-budget.ts";
import type { UnknownToken } from "../../access/core/agent-token-budget.ts";
import type { Invalid, Overtaken, Refused, TooLarge, Unsaved } from "./paste-outcome.ts";
import type { NeedsDelete } from "./thread-requirements.ts";

const REFUSED_HOST = codedRefusal(
  "refused-host",
  "url: the host, or an address that the link leads to, is not globally reachable",
);

const BUDGET_SPENT_MESSAGE =
  "This would add more Items than the daily budget of this agent token has left, so nothing was saved. Send fewer new links, or wait until the budget starts again at 00:00 UTC.";

export const BATCH_CUT_SHORT =
  "This agent token used up its daily budget of Items while the batch ran. The links saved before that stay, and so does the import cursor. The budget starts again at 00:00 UTC.";

const GONE = {
  "no-host": "url: no website has this address, so nothing was saved",
  "not-found": "url: nothing was found at this address, so nothing was saved",
  refused: "url: the link leads to an address that is not globally reachable",
} as const satisfies Readonly<Record<Exclude<WaitingState, (typeof TRIED_AGAIN)[number]>, string>>;

const WAITING = `Not saved yet: the link did not open. Threadsift tries again for ${String(WAITING_TRIED_HOURS)} hours and saves it when it opens.`;

const OVERTAKEN =
  "Another request removed or changed this Waiting link while it was opened, so nothing was saved. Send the link again to save it.";

const TOO_LARGE = {
  content: codedRefusal("too-large", `content: longer than ${byteSize(THREAD_CONTENT_BYTES)}`),
  page: codedRefusal("too-large", `page: longer than ${byteSize(PAGE_BYTES)}`),
} as const;

type Unanswered =
  | NeedsDelete
  | UnknownToken
  | BudgetSpent
  | Closed
  | Refused
  | Unsaved
  | Overtaken
  | TooLarge<keyof typeof TOO_LARGE>
  | Invalid<string>;

export type Refusal =
  | {
      readonly kind: "needs-delete";
      readonly status: 403;
      readonly body: ScopeRefusal;
    }
  | {
      readonly kind: "unknown-token";
      readonly status: 401;
      readonly challenge: "unknown";
      readonly body: CodedRefusal<"unknown-token">;
    }
  | {
      readonly kind: "budget-spent";
      readonly status: 429;
      readonly body: Readonly<z.infer<typeof BudgetRefusalSchema>>;
      readonly retryAfter: number;
    }
  | {
      readonly kind: "restoring";
      readonly status: 503;
      readonly body: Readonly<z.infer<typeof UnavailableResponseSchema>>;
    }
  | {
      readonly kind: "refused";
      readonly status: 400;
      readonly body: CodedRefusal<"refused-host">;
    }
  | {
      readonly kind: "invalid";
      readonly status: 400;
      readonly body: {
        readonly error: string;
        readonly code?: PageRefusal | undefined;
      };
    }
  | {
      readonly kind: "gone";
      readonly status: 400;
      readonly body: Readonly<{ error: string; code: "gone" }>;
    }
  | {
      readonly kind: "waiting";
      readonly status: 202;
      readonly body: Readonly<z.infer<typeof SaveWaitingSchema>>;
    }
  | {
      readonly kind: "overtaken";
      readonly status: 409;
      readonly body: Readonly<z.infer<typeof SaveOvertakenSchema>>;
    }
  | {
      readonly kind: "too-large";
      readonly status: 413;
      readonly body: CodedRefusal<"too-large">;
    };

export type AdmissionRefusal = Extract<Refusal, { readonly status: 401 | 429 | 503 }>;

export function refusalOf(outcome: Readonly<UnknownToken | BudgetSpent | Closed>): AdmissionRefusal;
export function refusalOf(outcome: Readonly<Unanswered>): Refusal;
export function refusalOf(outcome: Readonly<Unanswered>): Refusal {
  switch (outcome.kind) {
    case "needs-delete":
      return { kind: outcome.kind, status: 403, body: scopeRefusal("delete") };

    case "unknown-token":
      return { kind: outcome.kind, status: 401, challenge: "unknown", body: UNKNOWN_TOKEN_REFUSAL };

    case "budget-spent": {
      return {
        kind: outcome.kind,
        status: 429,
        body: { error: BUDGET_SPENT_MESSAGE, code: BUDGET_SPENT },
        retryAfter: retryAfterSeconds(outcome, Date.now()),
      };
    }

    case "restoring":
      return { kind: outcome.kind, status: 503, body: PASTE_RESTORING_REFUSAL };

    case "refused":
      return { kind: outcome.kind, status: 400, body: REFUSED_HOST };

    case "unsaved":
      return isTriedAgain(outcome.state)
        ? { kind: "waiting", status: 202, body: { error: WAITING, code: "waiting" } }
        : { kind: "gone", status: 400, body: { error: GONE[outcome.state], code: "gone" } };

    case "overtaken":
      return { kind: outcome.kind, status: 409, body: { error: OVERTAKEN, code: outcome.kind } };

    case "too-large":
      return { kind: outcome.kind, status: 413, body: TOO_LARGE[outcome.field] };

    case "invalid": {
      return {
        kind: outcome.kind,
        status: 400,
        body: { error: `${outcome.field}: ${outcome.reason}`, code: outcome.code },
      };
    }

    default:
      return outcome satisfies never;
  }
}
