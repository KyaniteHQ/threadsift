import { z } from "zod";

import { WholeCount } from "./whole-count.ts";

export const UNFINISHED_FETCHES = "unfinished-fetches";

export const OPEN_AT_EXPORT = "open-at-export";

export const UNIDENTIFIED_OPEN = "unidentified-open";

export const OpenWorkSchema = z.object({
  open: WholeCount,
  fetches: WholeCount,
  unidentified: WholeCount,
});
