import { z } from "zod";

import { AI_REASON_MAX } from "../../../core/contract/ai-contract.ts";
import type { AiTaskDefinition } from "../../../core/contract/ai-contract.ts";
import { plainText } from "../../../core/contract/plain-text.ts";
import { MERGES_PER_ANSWER, WEEKLY_TASK } from "../../../core/contract/proposal-contract.ts";
import type { MergeKind } from "../../../core/contract/proposal-contract.ts";
import { MERGE } from "./merge-kinds.ts";
import type { Sent } from "./proposal-sent.ts";

export interface ProposalsResult {
  readonly merges: ReadonlyArray<Readonly<{ from: number; into: number; reason: string }>>;
  readonly newestId?: number;
}

const MergeSchema = z
  .object({
    reason: plainText(AI_REASON_MAX),
    from: z.number().int().positive(),
    into: z.number().int().positive(),
  })
  .readonly();

export function keptMerges(merges: ProposalsResult["merges"]): ProposalsResult["merges"] {
  return merges.slice(0, MERGES_PER_ANSWER);
}

function mergesStandAlone(merges: ProposalsResult["merges"], { names }: Sent): boolean {
  const sent = new Set(names.map(({ id }) => id));
  const losers = new Set(merges.map(({ from }) => from));

  return (
    losers.size === merges.length &&
    merges.every(({ from, into }) => sent.has(from) && sent.has(into) && !losers.has(into))
  );
}

export function proposalsTask(kind: MergeKind, sent: Sent): AiTaskDefinition<ProposalsResult> {
  return {
    kind: WEEKLY_TASK[kind],
    instructions: MERGE[kind].instructions,
    prepareInput: (input) => input,
    schema: z
      .object({ merges: z.array(MergeSchema).readonly() })
      .refine(({ merges }) => mergesStandAlone(keptMerges(merges), sent), {
        error:
          "merges: from and into must be ids that were sent, no from may repeat, and no into may also be a from",
      }),
  };
}
