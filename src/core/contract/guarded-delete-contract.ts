import { z } from "zod";

import {
  ITEM_CHANGED_CODE,
  NOW_HEADER,
  SIGNED_IN_AGAIN_CODE,
  TOO_EARLY_CODE,
  TOO_LATE_CODE,
} from "./access-contract.ts";
import { ItemChangedSchema } from "./item-route-wire.ts";
import { WholeCount } from "./whole-count.ts";

export const DELETE_BOUND_MS = 60_000;

export const GuardedDeleteRequestSchema = z.object({
  itemRevision: WholeCount.describe("The `revision` of the Item as the owner saw it."),
  signIn: z
    .string()
    .min(1)
    .describe("`signIn` of the GET /api/session answer that the page was showing."),
  notAfter: WholeCount.describe(
    `The last moment at which the Instance may still delete the Item, in milliseconds since 1970 UTC, at most ${String(DELETE_BOUND_MS / 1000)} seconds ahead. Count it from \`${NOW_HEADER}\`, the header of every API answer that holds the Instance's time, not from the clock of the browser.`,
  ),
});

export type GuardedDeleteRequest = z.infer<typeof GuardedDeleteRequestSchema>;

const RaisedRevisionSchema = z.object({
  id: z.number().int(),
  from: WholeCount,
  to: WholeCount,
});

export type RaisedRevision = Readonly<z.infer<typeof RaisedRevisionSchema>>;

export const GuardedDeleteResponseSchema = z.discriminatedUnion("outcome", [
  z.object({
    outcome: z.literal("deleted"),
    raised: z
      .array(RaisedRevisionSchema)
      .readonly()
      .describe(
        "The Items that listed the deleted Item among their Related Items. This delete took it off their lists and changed nothing else of them, which raised their `revision` from `from` to `to`.",
      ),
  }),
  z.object({ outcome: z.literal("gone") }),
]);

export const DeleteRefusedSchema = z.union([
  z.object({ error: z.string(), code: z.literal(SIGNED_IN_AGAIN_CODE) }),
  ItemChangedSchema.extend({ code: z.enum([ITEM_CHANGED_CODE, TOO_LATE_CODE, TOO_EARLY_CODE]) }),
]);
