import { z } from "zod";

import { WholeCount } from "./whole-count.ts";

export const RevisedItemSchema = z.object({
  itemRevision: WholeCount.describe(
    "The `revision` of the Item once this request is stored. An Item answer that carries the same `revision` holds no later change.",
  ),
});
