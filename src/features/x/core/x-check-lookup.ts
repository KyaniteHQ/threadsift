import { z } from "zod";

import type { XPostGoneNote } from "../../../core/contract/x-read-note.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";
import { refusalOf } from "./x-api-answer.ts";
import { chargeOf } from "./x-api-metered.ts";
import { ProblemSchema, goneNoteOfProblem } from "./x-api-posts.ts";
import { sentOver } from "./x-check-wire.ts";
import type { Failed, Wire } from "./x-check-wire.ts";

export const LOOKUP_IDS = 100;

const LookupSchema = z.looseObject({ errors: z.array(ProblemSchema).optional() });

export interface GonePost {
  readonly id: string;
  readonly note: XPostGoneNote;
}

export type Looked =
  | {
      readonly kind: "looked";
      readonly gone: ReadonlyArray<GonePost>;
      readonly chargedMicros: number;
    }
  | (Failed & { readonly chargedMicros: number });

function goneIn(text: string): ReadonlyArray<GonePost> | null {
  const parsed = parsedJson(LookupSchema, text);

  return parsed === null
    ? null
    : (parsed.errors ?? []).flatMap((problem) => {
        const id = problem.resource_id ?? problem.value;
        const note = goneNoteOfProblem(problem.type);

        return note === null || id === undefined ? [] : [{ id, note }];
      });
}

export async function lookedUp(wire: Readonly<Wire>, ids: ReadonlyArray<string>): Promise<Looked> {
  const { answer, delivery } = await sentOver(wire, { path: `/2/tweets?ids=${ids.join(",")}` });
  const { micros: chargedMicros } = chargeOf(
    { kind: "resources", worst: { posts: ids.length, users: 0, media: 0 } },
    delivery,
  );

  if (answer.kind === "ok") {
    const gone = goneIn(answer.text);

    return gone === null
      ? { kind: "failed", reason: "api-answer-refused", chargedMicros }
      : { kind: "looked", gone, chargedMicros };
  }

  return { kind: "failed", reason: refusalOf(answer), chargedMicros };
}
