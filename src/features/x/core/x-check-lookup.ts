import { z } from "zod";

import type { XCheckFailure } from "../../../core/contract/x-api-contract.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";
import { refusalOf } from "./x-api-answer.ts";
import { chargeOf } from "./x-api-metered.ts";
import { isAbsentProblem } from "./x-api-posts.ts";
import { xApiSend } from "./x-api-request.ts";
import type { Wire } from "./x-check-wire.ts";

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
  | {
      readonly kind: "looked";
      readonly absent: ReadonlyArray<string>;
      readonly chargedMicros: number;
    }
  | { readonly kind: "failed"; readonly reason: XCheckFailure; readonly chargedMicros: number };

function absentIds(text: string): ReadonlyArray<string> | null {
  const parsed = parsedJson(LookupSchema, text);

  return parsed === null
    ? null
    : (parsed.errors ?? []).flatMap((problem) => {
        const id = problem.resource_id ?? problem.value;

        return isAbsentProblem(problem.type) && id !== undefined ? [id] : [];
      });
}

export async function lookedUp(wire: Readonly<Wire>, ids: ReadonlyArray<string>): Promise<Looked> {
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

  return { kind: "failed", reason: refusalOf(answer), chargedMicros };
}
