import { z } from "zod";

import { DAY_MS, MINUTE_MS } from "./time-units.ts";
import { WholeCount } from "./whole-count.ts";
import { X_CHECK_FAILURES } from "./x-api-contract.ts";

export const WORK_STOPPED_MS = 15 * MINUTE_MS;

export const BOOKMARKS_LATE_MS = 2 * DAY_MS;

export const SAFE_WITHOUT_COPY_MS = 7 * DAY_MS;

export const ACCESS_SHOWN_MS = 7 * DAY_MS;

const COPY_TROUBLES = [
  "half-set-up",
  "refused",
  "not-restorable",
  "incomplete",
  "overdue",
] as const;

export const SORTING = ["tidy", "related_pick"] as const;

export type CopyTrouble = (typeof COPY_TROUBLES)[number];

export const TIDIED = ["tidied", "corrected"] as const;

const DISMISSABLE = [
  "access",
  "x-removed",
  "copy-gone",
  "no-copy",
  "bookmarks",
  ...SORTING,
  ...TIDIED,
] as const;

const dismissable = <Notice extends (typeof DISMISSABLE)[number]>(notice: Notice) => ({
  notice: z.literal(notice),
  at: WholeCount,
});

export const LibraryNoticeSchema = z.discriminatedUnion("notice", [
  z.object({ notice: z.literal("work-stopped"), since: WholeCount.nullable() }),
  z.object({
    notice: z.literal("key"),
    key: z.enum(["x-api", "grok-bot", "github"]),
    paid: z.boolean(),
  }),
  z.object({ notice: z.literal("daily-copy"), trouble: z.enum(COPY_TROUBLES) }),
  z.object({
    notice: z.literal("x-check"),
    reason: z.enum(X_CHECK_FAILURES).nullable(),
    posts: WholeCount,
    limitMicros: WholeCount,
    spentMicros: WholeCount,
  }),
  z.object({ notice: z.literal("text-lost"), id: WholeCount, title: z.string().nullable() }),
  z.object(dismissable("tidy")),
  z.object(dismissable("related_pick")),
  z.object(dismissable("bookmarks")),
  z.object({ ...dismissable("x-removed"), posts: WholeCount }),
  z.object(dismissable("copy-gone")),
  z.object({
    ...dismissable("access"),
    signIns: WholeCount,
    passkeys: z.array(z.string()).readonly(),
    tokens: z.array(z.string()).readonly(),
  }),
  z.object(dismissable("no-copy")),
]);

export type LibraryNotice = Readonly<z.infer<typeof LibraryNoticeSchema>>;

export const DismissNoticeSchema = z.object({ notice: z.enum(DISMISSABLE), at: WholeCount });

export type DismissNotice = Readonly<z.infer<typeof DismissNoticeSchema>>;
