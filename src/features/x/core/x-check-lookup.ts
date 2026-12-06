import { z } from "zod";

import { X_API_POST_MICROS, type XCheckFailure } from "../../../core/contract/x-api-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";
import { chargeOf } from "./x-api-metered.ts";
import { isAbsentProblem } from "./x-api-posts.ts";
import { xApiSend } from "./x-api-request.ts";
import { checkReleased, checkReserved } from "./x-check-spend.ts";
import { type Wire, failureOf } from "./x-check-wire.ts";

export const LOOKUP_IDS = 100;

const OK = 200;

const LookupSchema = z.looseObject({
  errors: z
    .array(
      z.looseObject({
        type: z.string().optional(),
        resource_id: z.string().optional(),
        value: z.string().optional(),
      }),
    )
    .optional(),
});

export type Looked =
  | { readonly kind: "looked"; readonly absent: readonly string[]; readonly chargedMicros: number }
  | { readonly kind: "failed"; readonly reason: XCheckFailure; readonly chargedMicros: number };

function absentIds(text: string): readonly string[] | null {
  const parsed = parsedJson(LookupSchema, text);

  return parsed === null
    ? null
    : (parsed.errors ?? []).flatMap((problem) => {
        const id = problem.resource_id ?? problem.value;

        return isAbsentProblem(problem.type) && id !== undefined ? [id] : [];
      });
}

export async function lookedUp(wire: Readonly<Wire>, ids: readonly string[]): Promise<Looked> {
  const { answer, delivery } = await xApiSend({ ...wire, path: `/2/tweets?ids=${ids.join(",")}` });
  const { micros: chargedMicros } = chargeOf(
    { kind: "resources", worst: { posts: ids.length, users: 0 } },
    delivery,
  );

  if (delivery.kind === "answered" && delivery.status === OK) {
    const absent = absentIds(delivery.text);

    return absent === null
      ? { kind: "failed", reason: "api-answer-refused", chargedMicros }
      : { kind: "looked", absent, chargedMicros };
  }

  return { kind: "failed", reason: failureOf(answer), chargedMicros };
}

export interface Looking {
  readonly absent: readonly string[];
  readonly failure: XCheckFailure | null;
}

export interface Budget {
  readonly db: Database;
  readonly wire: () => Wire;
  readonly day: string;
  readonly limitMicros: number;
}

async function lookedUpIds(budget: Readonly<Budget>, ids: readonly string[]): Promise<Looking> {
  const { db, day, limitMicros } = budget;
  const reservedMicros = ids.length * X_API_POST_MICROS;

  if (!(await checkReserved(db, day, reservedMicros, limitMicros)))
    return { absent: [], failure: "over-limit" };

  const looked = await lookedUp(budget.wire(), ids);

  await checkReleased(db, day, Math.max(0, reservedMicros - looked.chargedMicros));

  return looked.kind === "looked"
    ? { absent: looked.absent, failure: null }
    : { absent: [], failure: looked.reason };
}

export async function lookedUpFrom(
  budget: Readonly<Budget>,
  rest: readonly string[],
  found: readonly string[],
): Promise<Looking> {
  if (rest.length === 0) return { absent: found, failure: null };

  const looking = await lookedUpIds(budget, rest.slice(0, LOOKUP_IDS));
  const absent = [...found, ...looking.absent];

  return looking.failure === null
    ? lookedUpFrom(budget, rest.slice(LOOKUP_IDS), absent)
    : { absent, failure: looking.failure };
}
