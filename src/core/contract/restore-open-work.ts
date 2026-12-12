import { z } from "zod";

import { WholeCount } from "./whole-count.ts";

export const OPEN_RECORDED = "open-recorded";

export const OPEN_UNRECORDED = "open-unrecorded";

export const OpenWorkSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("recorded"), items: WholeCount }),
  z.object({ kind: z.literal("unrecorded"), items: WholeCount }),
]);
