/* oxlint-disable threadsift/no-comments, eslint/max-lines, typescript/prefer-readonly-parameter-types -- An oracle states each law as prose above its code, in one file that holds its model, driver and check, and its parameters are the test Instance and the framework's Observation. */
/*
This oracle owns what one pasted X link makes the X API reader take from X, and
what the Item then stores and says about it: which replies and posts of the
author it keeps, how far the read goes within the limits, and whether the Item
shows that the read stopped early. It owns the request plan, nextRequest in
src/features/x/core/x-api-plan.ts, the reader that carries it out,
fetchedByXApi in src/features/x/core/x-api-read.ts, and the cut that stores
what it read, rankedThread in src/features/x/core/x-replies-ranked.ts, with
what each calls.

    paste x.com/reader_one/status/<first post>   // → the Item holds the post, the author's own posts and the replies of other people that the read took, up to 40 of them
    X answers 429 to the second search           // → the Item holds what the first search gave, and its note says that replies were not read
    the per-Item limit leaves less than a page   // → the same note, naming the limit
    a post with no replies, or a link to a reply // → no search is sent

A conversation that reports 461 replies holds a thread of 45 posts that its
author wrote and 60 replies of other people with up to 1,000 likes, and X's
search returns no more of its replies. How many of the 60 does the Item keep?
Every post of the thread is a reply too, so a count that adds them reads 45
after the author's search, and the read stops there with none. Likewise an
author whose answers have more likes than any reply of other people outranks
those replies in a cut that ranks them together, so the Item keeps the answers
and none of the replies of other people. A refresh whose earliest replies gain
likes and the author's answers must still keep the replies of other people that
the Item holds, though the answers fill the count of comments that it holds. An author
who changes their handle between two reads is the same author, so the refresh is
compared with the saved thread by that identity, and a caller who replaces its
Digest while a read runs gets the picks of the Digest that is pending when the
read publishes.

The reader works in two sizes. A conversation that its first post says holds at
most 100 replies is read in one or two pages of its newest posts. A larger one
is read as the author's own posts first, then as the replies of other people
with at least 100, then at least 10, then at least 1 like, until 40 of them are
held. A search waits one second after the one before it. X bills each post and
each user that an answer returns, so a read that stops keeps what it took and
asks for nothing more. A page is as large as the money left allows, at most 100
and at least 10, the least that X's search takes.

The model writes that plan out for the generated conversation, request by
request: the page each search holds, what it costs with the users it returns,
where the plan ends, and whether a page that the limits shortened leaves the
read short. It writes the documented cut for what the read took: the replies of
other people ranked by likes, then the older first, at least 20 and at most 40
of them, the 80% likes rule between, the author's answers with the replies they
answer, and the author's unbroken thread of the posts that were taken. It
repeats this for each refresh of the Item.

Others' replies: for every conversation whose first post is pasted, the read
takes the replies of other people that those pages hold, up to 40 of them
however many posts the author wrote, unless X fails an answer or the limits
leave less than the least page. Stopped reads: a read that ends before the
plan does shows it in the Item's X note and offers Try again, a read that ends
complete shows no note, and every read, stopped or complete, stores the
author's thread and the replies that the cut keeps of what it took, and a
refresh that took fewer replies than the Item stores keeps the saved thread
and says why. Spend: no request asks for more than the limits leave, the
searches are the plan's, the spend the Instance records is what X's answers
cost, and a post with no replies, or a link to a reply, sends no search.

The driver runs a real Instance on its own database whose X address is a
loopback server that serves literal answers made from the conversation, newest
first, in pages, with min_likes and start_time. The server fails the search
that the history names, and counts every post and user it sends. The driver
pastes the link and each refresh, reads the Item and the stored replies after
each, and reads the spend rows. No call leaves the machine.

Limits: no quoted post, so the quote lookups are not judged; the first lookup
never fails; a refresh whose first lookup the limits would leave unpaid is not
run; every reply of another person answers the first post and holds text; a
conversation of at most 100 replies holds at most 200 posts; the author's own
posts of the conversation hold the unbroken thread and the author's answers to
the replies of others. The day's limit is read once, so a read that crosses
00:00 UTC is not judged. A refresh that finds fewer replies is a conversation
whose later posts X no longer shows, made by dropping half of the replies of
other people.
*/
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { array, boolean, constant, constantFrom, integer, nat, oneof, record } from "fast-check";
import { z } from "zod";

import { X_API_POST_MICROS, X_API_USER_MICROS } from "../src/core/contract/x-api-contract.ts";
import { Instance, SECRET_KEY } from "../test/instance.ts";
import type { Json } from "../test/instance.ts";
import { until } from "../test/library-fixtures.ts";
import {
  AUTHOR_HANDLE,
  LOOKUP_WORST_MICROS,
  ROOT_TEXT,
  declaredOf,
  fingerprint,
  pickedOf,
  worldOf,
} from "./x-conversation.ts";
import type { Spec } from "./x-conversation.ts";
import { beforePublication, progressGuard } from "./x-database-hooks.ts";
import type { ProgressGuard } from "./x-database-hooks.ts";
import { FAILURES, startLoopback } from "./x-loopback.ts";
import type { Fault } from "./x-loopback.ts";
import { X_REPLIES_KEPT_MAX, expectedReads } from "./x-read-model.ts";
import type { Expected, PlannedRead } from "./x-read-model.ts";

const DECISION = "Decision by Omer Faruk Oruc (GitHub OmerFarukOruc), 2026-12-16";

const SMALL_REPLIES = 100;
const FULL_PAGE = 100;
const SMALLEST_PAGE = 10;
const ROOT_MICROS = X_API_POST_MICROS + X_API_USER_MICROS;
const REPLIES_PAGE_MICROS = FULL_PAGE * ROOT_MICROS;
const MIN_DAY_LIMIT = 300_000;
const NO_LIMIT = 10_000_000;
const WIDE_DAY = 100_000_000;
const LIKES = [0, 1, 2, 9, 10, 11, 99, 100, 101, 1000] as const;
const ITEM_LIMITS = [
  100_000,
  150_000,
  165_000,
  250_000,
  400_000,
  620_000,
  1_000_000,
  NO_LIMIT,
] as const;
const DAY_ROOMS = [
  60_000,
  65_000,
  90_000,
  150_000,
  165_000,
  500_000,
  620_000,
  3_000_000,
  WIDE_DAY,
] as const;

interface Refresh {
  readonly world: "same" | "fewer";
  readonly answered: boolean;
  readonly renamed: boolean;
  readonly fault: Fault | null;
}

interface History {
  readonly others: ReadonlyArray<number>;
  readonly parts: number;
  readonly answers: number;
  readonly answerLikes: number;
  readonly lateThread: boolean;
  readonly hidden: number;
  readonly link: "first" | "reply";
  readonly bulk: boolean;
  readonly pick: boolean;
  readonly swap: boolean;
  readonly item: number;
  readonly dayLeft: number;
  readonly fault: Fault | null;
  readonly refreshes: ReadonlyArray<Refresh>;
}

interface Plan {
  readonly spec: Spec;
  readonly pick: boolean;
  readonly swap: boolean;
  readonly item: number;
  readonly dayLimit: number;
  readonly daySpent: number;
  readonly fault: Fault | null;
  readonly refreshes: ReadonlyArray<PlannedRead>;
}

/*
The grammar. The likes of a reply sit on both sides of each step of the ladder,
and the author's own posts run from none to 60 with the lengths around 40 over
-represented. The author's answers have likes of their own, so that a cut that
ranks them with the replies of other people shows. A reply count that X
reports can hold replies that search never returns, which is how a
conversation of a few visible replies reads as large. A refresh reads the same
conversation again, or one whose later replies X no longer shows, and may fail
a search of its own.
*/
const authorPosts = oneof(
  constantFrom(0, 1, 2, 38, 39, 40, 41, 45, 50, 60),
  integer({ min: 0, max: 60 }),
);

const fault = oneof(
  { weight: 3, arbitrary: constant(null) },
  {
    weight: 2,
    arbitrary: record({ at: integer({ min: 1, max: 5 }), how: constantFrom(...FAILURES) }),
  },
);

const refresh = record({
  world: constantFrom("same" as const, "fewer" as const),
  answered: boolean(),
  renamed: constantFrom(false, false, true),
  fault,
});

const refreshes = oneof(
  { weight: 3, arbitrary: array(refresh, { minLength: 0, maxLength: 0 }) },
  { weight: 1, arbitrary: array(refresh, { minLength: 1, maxLength: 2 }) },
);

const history = record({
  others: array(constantFrom(...LIKES), { minLength: 0, maxLength: 110 }),
  parts: authorPosts,
  answers: nat(45),
  answerLikes: constantFrom(...LIKES),
  lateThread: boolean(),
  hidden: constantFrom(0, 0, 40, 400),
  link: constantFrom("first" as const, "first" as const, "first" as const, "reply" as const),
  bulk: constantFrom(false, false, false, true),
  pick: boolean(),
  swap: constantFrom(false, false, true),
  item: oneof(constantFrom(...ITEM_LIMITS), constantFrom(NO_LIMIT, NO_LIMIT)),
  dayLeft: oneof(constantFrom(...DAY_ROOMS), constantFrom(WIDE_DAY, WIDE_DAY)),
  fault,
  refreshes,
});

function specOf(
  raw: Readonly<Omit<History, "item" | "dayLeft" | "fault" | "refreshes" | "pick" | "swap">>,
): Spec {
  return {
    others: raw.others,
    parts: raw.parts,
    answers: Math.min(raw.answers, raw.others.length),
    answerLikes: raw.answerLikes,
    lateThread: raw.lateThread,
    hidden: raw.hidden,
    link: raw.others.length === 0 ? "first" : raw.link,
    bulk: raw.bulk,
    renamed: false,
  };
}

const ANSWERED_EARLIEST = 20;
const GAINED_LIKES = 10_000;

function answeredOf(spec: Readonly<Spec>): Spec {
  return {
    ...spec,
    others: spec.others.map((likes, at) => (at < ANSWERED_EARLIEST ? GAINED_LIKES : likes)),
    answers: Math.max(spec.answers, Math.min(ANSWERED_EARLIEST, spec.others.length)),
  };
}

function fewerOf(spec: Readonly<Spec>): Spec {
  const others = spec.others.slice(0, Math.ceil(spec.others.length / 2));

  return { ...spec, others, answers: Math.min(spec.answers, others.length) };
}

function resolve(raw: Readonly<History>): Plan {
  const spec = specOf(raw);
  const dayLimit = Math.max(raw.item, MIN_DAY_LIMIT, raw.dayLeft);

  return {
    spec,
    pick: raw.pick,
    swap: raw.pick && raw.swap,
    item: raw.item,
    dayLimit,
    daySpent: dayLimit - raw.dayLeft,
    fault: raw.fault,
    refreshes: raw.refreshes.map((again) => {
      const later = again.world === "fewer" ? fewerOf(spec) : spec;
      const refreshed = again.answered ? answeredOf(later) : later;

      return {
        spec: { ...refreshed, renamed: again.renamed },
        fault: again.fault,
        pick: false,
        swap: false,
      };
    }),
  };
}

/*
The model. It reads the plan only: the conversation, the limits, the failures
that the history names, and each refresh. x-read-model.ts writes out the
requests of the documented plan, what the Item stores of what they took, and
what it shows.
*/
interface Owed {
  readonly reads: ReadonlyArray<Expected>;
  readonly large: boolean;
}

const roomOf = (plan: Readonly<Plan>): number => Math.min(plan.item, plan.dayLimit - plan.daySpent);

const readsOf = (plan: Readonly<Plan>): ReadonlyArray<PlannedRead> => [
  { spec: plan.spec, fault: plan.fault, pick: plan.pick, swap: plan.swap },
  ...plan.refreshes,
];

function owedOf(plan: Readonly<Plan>): Owed {
  const { spec } = plan;
  const room = { item: plan.item, day: plan.dayLimit - plan.daySpent };

  return {
    reads: expectedReads(readsOf(plan), room),
    large: spec.link !== "reply" && declaredOf(spec) > SMALL_REPLIES,
  };
}

const SeenSchema = z.object({
  index: z.number(),
  unsettled: z.string().nullable(),
  searches: z.number(),
  charged: z.number(),
  takenOthers: z.array(z.string()),
  takenAuthor: z.array(z.string()),
  overrun: z.string().nullable(),
  recordedItem: z.number(),
  recordedDay: z.number(),
  note: z.string().nullable(),
  retry: z.string().nullable(),
  fetch: z.string().nullable(),
  rootKept: z.boolean(),
  storedReplies: z.array(z.string()),
  storedRows: z.array(z.string()),
  storedParts: z.array(z.string()),
  keptIds: z.array(z.string()),
});

type Seen = z.infer<typeof SeenSchema>;

const seenOf = (trace: ReadonlyArray<Observation>): ReadonlyArray<Seen> =>
  trace.flatMap((seen) => (seen.checkpoint === "read" ? [SeenSchema.parse(seen.value)] : []));

/*
The driver. One history is one Instance and one loopback server. It saves the
token, the reader, the limits and the day's earlier spend through the routes
and the table the Settings screen writes, pastes the link and each refresh,
and waits until the Item shows a result or a job has failed or waits for a
later day. An Item that cannot settle, or that cannot be read, is recorded as
unsettled with the reason, never thrown, so a planted fault in the reader is
judged by a law and is not a crash. It reads the Item, the stored replies and
the spend rows once the Item has settled.
*/
const SavedSchema = z.object({ item: z.object({ id: z.number() }) });

const RepliesSchema = z.object({ id: z.string() });
const RowsSchema = z.object({
  id: z.string(),
  author: z.string().nullable(),
  score: z.number().nullable(),
  parentId: z.string().nullable(),
  body: z.string(),
});

const PART_TEXT = /part (\d+) with words/gu;

const JOB_THREW = "select count(*) as n from jobs where item_id = ? and attempts > 0";

type Detail = Awaited<ReturnType<Instance["detail"]>>;

function whyUnsettled(instance: Instance, item: Readonly<Detail>): string | null {
  if (instance.database.count(JOB_THREW, item.id) > 0) return "a job threw and waits to retry";

  if (item.wait !== null) return "the Item waits: " + item.wait.reason;

  return item.status === "failed" ? "the Item failed: " + item.reason : null;
}

const messageOf = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);

async function settled(
  instance: Instance,
  id: number,
  guard: Readonly<ProgressGuard>,
): Promise<string | null> {
  try {
    const { why } = await until(
      "Item " + String(id) + " shows a result",
      async () => {
        const stuck = guard.tripped();

        if (stuck !== null) return { why: stuck, shown: true };

        const item = await guard.uncounted(() => instance.detail(id));

        return { why: whyUnsettled(instance, item), shown: item.status !== "processing" };
      },
      ({ why: reason, shown }) => reason !== null || shown,
      60_000,
    );

    return why;
  } catch (cause) {
    return messageOf(cause);
  }
}

async function configured(instance: Instance, plan: Readonly<Plan>): Promise<void> {
  const steps = [
    ["PUT", "/api/settings/x-api", { token: "synthetic-bearer-token" }],
    ["PUT", "/api/settings/x", { reader: "x-api" }],
    [
      "PUT",
      "/api/settings/x-api/limits",
      { checkLimitMicros: 5_000_000, itemLimitMicros: plan.item, dayLimitMicros: plan.dayLimit },
    ],
  ] as const;

  for (const [method, path, body] of steps) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- each setting waits for the one before it.
    const saved = await instance.send(method, path, body);

    if (saved.status !== 200) throw new Error(path + " answered " + String(saved.status));
  }

  if (plan.daySpent > 0) {
    instance.database.exec(
      "insert into x_api_spend (day, micros) values (?, ?)",
      new Date().toISOString().slice(0, 10),
      plan.daySpent,
    );
  }
}

const SPENT_ON_DAY = "select coalesce(sum(micros), 0) as n from x_api_spend";
const SPENT_ON_ITEM =
  "select coalesce(sum(micros), 0) as n from x_api_item_spend where item_id = ?";
const STORED_REPLIES =
  "select id, author, score, parent_id as parentId, body from thread_comments where item_id = ? and kind = 'comment' and generation = (select max(generation) from threads where item_id = ?)";
const KEPT_REPLIES =
  "select id from thread_comments where item_id = ? and kind = 'comment' and kept = 1 and generation = (select max(generation) from threads where item_id = ?)";

const UNREAD: Omit<Seen, "index" | "unsettled"> = {
  searches: 0,
  charged: 0,
  takenOthers: [],
  takenAuthor: [],
  overrun: null,
  recordedItem: 0,
  recordedDay: 0,
  note: null,
  retry: null,
  fetch: null,
  rootKept: false,
  storedReplies: [],
  storedRows: [],
  storedParts: [],
  keptIds: [],
};

type Server = Awaited<ReturnType<typeof startLoopback>>;

const CALLER_DIGEST = {
  title: "Backing up SQLite safely",
  topic: "Databases",
  tags: ["sqlite"],
  summary: "Use the online backup command.\nCheck the copy opens.",
  keyPoints: ["A file copy can tear a page"],
};

const linkOf = (server: Server): string =>
  "https://x.com/" + AUTHOR_HANDLE + "/status/" + server.linkId;

const withDigest = (url: string, keptComments: ReadonlyArray<string>): Json => ({
  url,
  digest: { ...CALLER_DIGEST, keptComments },
});

function pastedBy(server: Server, read: Readonly<PlannedRead>): Json {
  const url = linkOf(server);
  const picked = read.pick ? pickedOf(read.spec) : null;
  const decoy = worldOf(read.spec).posts.findLast(({ role }) => role === "other");

  if (picked === null) return { url };

  return withDigest(url, read.swap ? (decoy === undefined ? [] : [decoy.id]) : [picked]);
}

interface Replacing {
  action: (() => Promise<void>) | null;
}

const replacedBy = (replacing: Replacing) => async (): Promise<void> => {
  const { action } = replacing;

  replacing.action = null;
  await action?.();
};

function replacementOf(
  instance: Instance,
  server: Server,
  read: Readonly<PlannedRead>,
): (() => Promise<void>) | null {
  const picked = pickedOf(read.spec);

  if (!read.swap || picked === null) return null;

  return async () => {
    const answered = await instance.send(
      "POST",
      "/api/items",
      withDigest(linkOf(server), [picked]),
    );

    if (answered.status !== 200) {
      throw new Error("the second Paste answered " + String(answered.status));
    }
  };
}

function storedOf(instance: Instance, itemId: number) {
  const rows = instance.database.rows(RowsSchema, STORED_REPLIES, itemId, itemId);
  const kept = instance.database.rows(RepliesSchema, KEPT_REPLIES, itemId, itemId);

  return {
    storedReplies: rows.map(({ id }) => id).toSorted(),
    storedRows: rows
      .map(
        ({ id, author, score, parentId, body }) =>
          [id, author ?? "", String(score ?? ""), parentId ?? ""].join(":") +
          "=" +
          fingerprint(body),
      )
      .toSorted(),
    keptIds: kept.map(({ id }) => id).toSorted(),
  };
}

async function readOf(
  instance: Instance,
  server: Server,
  read: Readonly<PlannedRead>,
  context: Readonly<{ index: number; guard: ProgressGuard; replacing: Replacing }>,
): Promise<Seen> {
  const { index, guard, replacing } = context;
  const { served } = server;
  const before = served.spent;

  replacing.action = replacementOf(instance, server, read);

  try {
    const { item } = await instance.read("POST", "/api/items", SavedSchema, pastedBy(server, read));
    const unsettled = await settled(instance, item.id, guard);

    if (guard.tripped() !== null) return { ...UNREAD, index, unsettled };

    const detail = await guard.uncounted(() => instance.detail(item.id));
    const postText = detail.postText ?? "";

    return {
      index,
      unsettled,
      searches: served.searches,
      charged: served.spent - before,
      takenOthers: [...served.others].toSorted(),
      takenAuthor: [...served.author].toSorted(),
      overrun: served.overrun,
      recordedItem: instance.database.count(SPENT_ON_ITEM, item.id),
      recordedDay: instance.database.count(SPENT_ON_DAY),
      note: detail.xNote,
      retry: detail.retry,
      fetch: detail.fetch,
      rootKept: postText.startsWith(ROOT_TEXT),
      ...storedOf(instance, item.id),
      storedParts: [...postText.matchAll(PART_TEXT)].map(([, id]) => id ?? ""),
    };
  } catch (cause) {
    return { ...UNREAD, index, unsettled: "the Item could not be read: " + messageOf(cause) };
  }
}

async function driven(
  plan: Readonly<Plan>,
  observe: (checkpoint: string, value: Seen) => void,
): Promise<void> {
  const room = { item: plan.item, day: plan.dayLimit - plan.daySpent };
  const server = await startLoopback(plan.spec, room);
  const guard = progressGuard();
  const replacing: Replacing = { action: null };

  try {
    const instance = await Instance.start({
      secretKey: SECRET_KEY,
      xApiOrigin: server.url,
      wrapDatabase: (db) => guard.database(beforePublication(db, replacedBy(replacing))),
    });

    try {
      await instance.setUp();
      await configured(instance, plan);

      let stuck: string | null = null;

      for (const [index, read] of readsOf(plan).slice(0, owedOf(plan).reads.length).entries()) {
        server.begin(read.fault, read.spec);
        guard.begin();
        // oxlint-disable-next-line eslint/no-await-in-loop -- each read follows the Item that the one before it left.
        const seen = await (stuck === null
          ? readOf(instance, server, read, { index, guard, replacing })
          : Promise.resolve({
              ...UNREAD,
              index,
              unsettled: "an earlier read made no progress: " + stuck,
            }));

        stuck ??= guard.tripped();
        observe("read", seen);
      }
    } finally {
      guard.release();
      await instance.close();
    }
  } finally {
    await server.stop();
  }
}

const failed = (law: string, message: string): Verdict => violation("read", message, law);

const label = (seen: Readonly<Seen>): string => "read " + String(seen.index + 1) + ": ";

type Judge = (seen: Readonly<Seen>, expected: Readonly<Expected>) => Verdict | undefined;

function eachRead(
  law: string,
  trace: ReadonlyArray<Observation>,
  owed: Readonly<Owed>,
  judge: Judge,
): Verdict {
  const reads = seenOf(trace);

  if (reads.length !== owed.reads.length) {
    return failed(
      law,
      "the driver recorded " +
        String(reads.length) +
        " reads where the plan runs " +
        String(owed.reads.length),
    );
  }

  for (const [at, seen] of reads.entries()) {
    const expected = owed.reads[at];

    if (seen.unsettled !== null) {
      return failed(law, label(seen) + "the Item did not settle: " + seen.unsettled);
    }

    const verdict = expected === undefined ? undefined : judge(seen, expected);

    if (verdict !== undefined) return verdict;
  }

  return pass;
}

function takes(seen: Readonly<Seen>, expected: Readonly<Expected>): Verdict | undefined {
  return (
    differs(
      "read",
      "others",
      seen.takenOthers,
      expected.others,
      label(seen) + "the read took other replies of other people than the pages of the plan hold",
    ) ??
    differs(
      "read",
      "others",
      seen.takenAuthor,
      expected.author,
      label(seen) + "the read took other posts of the author than the pages of the plan hold",
    )
  );
}

function shownOf(
  seen: Readonly<Seen>,
  { shown: owedShown, rootKept, digested }: Readonly<Expected>,
): Verdict | undefined {
  return (
    differs(
      "read",
      "stopped",
      seen.note,
      owedShown.note,
      label(seen) + "the Item's X note is not what the end of the read owes",
    ) ??
    differs(
      "read",
      "stopped",
      [seen.fetch, seen.retry === "digest" && digested ? owedShown.retry : seen.retry],
      [owedShown.fetch, owedShown.retry],
      label(seen) + "the Item's fetch result and Try again are not what the end of the read owes",
    ) ??
    (seen.rootKept === rootKept
      ? undefined
      : failed("stopped", label(seen) + "the Item does not hold the post that the link names"))
  );
}

function stored(seen: Readonly<Seen>, expected: Readonly<Expected>): Verdict | undefined {
  return (
    differs(
      "read",
      "stopped",
      seen.storedParts,
      expected.parts,
      label(seen) +
        "the Item's author thread is not the unbroken run of the author's posts that the read took",
    ) ??
    differs(
      "read",
      "stopped",
      seen.storedReplies,
      expected.replies,
      label(seen) +
        "the Item's stored replies are not what the cut keeps of the replies that the read took",
    ) ??
    differs(
      "read",
      "stopped",
      seen.storedRows,
      expected.rows,
      label(seen) +
        "the Item's stored replies hold other text, authors, scores or parents than the replies that the read took",
    ) ??
    (expected.kept === null
      ? undefined
      : differs(
          "read",
          "stopped",
          seen.keptIds,
          expected.kept,
          label(seen) + "the Digest's Kept comments are not the picks that the cut stores",
        ))
  );
}

const judgeStopped: Judge = (seen, expected) => shownOf(seen, expected) ?? stored(seen, expected);

function spendOf(
  plan: Readonly<Plan>,
  trace: ReadonlyArray<Observation>,
  owed: Readonly<Owed>,
): Verdict {
  const charges = owed.reads.map(({ spent }) => spent);
  const cumulative = (index: number): number =>
    charges.slice(0, index + 1).reduce((sum, spent) => sum + spent, 0);

  return eachRead("spend", trace, owed, (seen, expected) => {
    if (seen.overrun !== null) {
      return failed("spend", label(seen) + "a request passed the limits: " + seen.overrun);
    }

    return (
      differs(
        "read",
        "spend",
        seen.searches,
        expected.searches,
        label(seen) + "the read sent other searches than the plan",
      ) ??
      differs(
        "read",
        "spend",
        seen.charged,
        expected.spent,
        label(seen) + "X's answers cost other than the plan's pages",
      ) ??
      differs(
        "read",
        "spend",
        seen.recordedItem,
        cumulative(seen.index),
        label(seen) + "the Item's recorded spend is not what X's answers cost",
      ) ??
      differs(
        "read",
        "spend",
        seen.recordedDay,
        plan.daySpent + cumulative(seen.index),
        label(seen) + "the day's recorded spend is not what X's answers cost",
      )
    );
  });
}

/*
The states a law needs, read from the plan alone. The ladder's third step is
owed when fewer than 40 replies hold 100 likes or more and fewer than 40 hold
10 or more, and some hold at least 1.
*/
const bothSides = (plan: Readonly<Plan>): boolean =>
  [
    [99, 100],
    [9, 10],
    [0, 1],
  ].some(([low, high]) => [low, high].every((likes) => plan.spec.others.includes(likes ?? 0)));

const pricePerPost = ({ large }: Readonly<Owed>): number =>
  large ? X_API_POST_MICROS : ROOT_MICROS;

function refreshStates(owed: Readonly<Owed>): ReadonlyArray<string> {
  const later = owed.reads.slice(1);

  return [
    ...(later.some(
      ({ shown: owedShown }) => owedShown.fetch === "unreadable" && owedShown.retry === "paste",
    )
      ? ["a stopped refresh kept the saved thread"]
      : []),
    ...(later.some(({ shown: owedShown }) => owedShown.note === "x-fewer-replies")
      ? ["a completed refresh found fewer replies"]
      : []),
    ...(later.some(({ shown: owedShown }) => owedShown.fetch === "ok" && owedShown.note === null)
      ? ["a completed refresh replaced the thread"]
      : []),
  ];
}

function statesOf(plan: Readonly<Plan>): ReadonlyArray<string> {
  const owed = owedOf(plan);
  const [first] = owed.reads;
  const { spec } = plan;
  const reads = first !== undefined && first.searches > 0;
  const states: Array<string> = [];

  if (reads) {
    states.push(owed.large ? "large conversation" : "small conversation");
  } else {
    states.push("no search owed");
  }

  if (owed.large && spec.parts + spec.answers >= X_REPLIES_KEPT_MAX) {
    states.push("author wrote 40 or more");
  }
  if (owed.large && spec.answers >= 1) states.push("author answered others");
  if (plan.refreshes.some((later) => later.spec.others.includes(GAINED_LIKES))) {
    states.push("a refresh answered the earliest replies");
  }
  if (reads && spec.bulk) states.push("replies of 24,000 bytes");
  if (plan.refreshes.some((later) => later.spec.renamed)) {
    states.push("the author changed the handle on a refresh");
  }
  if (plan.pick && plan.refreshes.length > 0 && pickedOf(spec) !== null) {
    states.push("a refresh followed a caller's Digest");
  }
  if (plan.swap && pickedOf(spec) !== null && (first?.replies.length ?? 0) > 0) {
    states.push("a caller replaced its Digest during the read");
  }
  if (plan.pick && pickedOf(spec) !== null) states.push("a Digest names an answer");
  if (owed.large && first?.searches === 4) states.push("third step of the ladder");
  if (bothSides(plan)) states.push("likes on both sides of a step");
  if (roomOf(plan) < REPLIES_PAGE_MICROS) states.push("limit below a full page");
  if (roomOf(plan) === LOOKUP_WORST_MICROS) states.push("limit leaves exactly the first lookup");
  if (reads && roomOf(plan) - ROOT_MICROS === SMALLEST_PAGE * pricePerPost(owed)) {
    states.push("limit leaves exactly a page of 10 posts");
  }
  if (declaredOf(spec) === SMALL_REPLIES) states.push("conversation counts exactly 100 replies");
  if (first?.others.length === X_REPLIES_KEPT_MAX) {
    states.push("exactly 40 replies of other people held");
  }
  if (plan.fault === null) states.push("no failure planned");
  else states.push("failure planned at search " + String(plan.fault.at), "a failure planned");

  return [...states, ...refreshStates(owed)];
}

const BASE: History = {
  others: [],
  parts: 0,
  answers: 0,
  answerLikes: 0,
  lateThread: false,
  hidden: 0,
  link: "first",
  bulk: false,
  pick: false,
  swap: false,
  item: NO_LIMIT,
  dayLeft: WIDE_DAY,
  fault: null,
  refreshes: [],
};

const sameLikes = (count: number, likes: number): ReadonlyArray<number> =>
  Array.from({ length: count }, () => likes);

const LADDER = [
  ...sameLikes(20, 100),
  ...sameLikes(10, 10),
  ...sameLikes(25, 1),
  ...sameLikes(10, 0),
];

const BY_ONE_HUNDRED = { ...BASE, others: sameLikes(60, 100), hidden: 400 } as const;

const CASES = {
  "a thread of 45 posts and 60 replies with 1,000 likes": {
    ...BASE,
    others: sameLikes(60, 1000),
    parts: 45,
    hidden: 400,
  },
  "a thread of 39 posts and 60 replies with 1,000 likes": {
    ...BASE,
    others: sameLikes(60, 1000),
    parts: 39,
    hidden: 400,
  },
  "the author answers 40 people": {
    ...BASE,
    others: sameLikes(50, 1000),
    answers: 40,
    hidden: 400,
  },
  "the author answers 40 people with 1,000 likes each and 60 others have 100": {
    ...BASE,
    others: [...sameLikes(40, 0), ...sameLikes(60, 100)],
    answers: 40,
    answerLikes: 1000,
    hidden: 400,
    item: 1_000_000,
  },
  "a small conversation whose search answers 429": {
    ...BASE,
    others: sameLikes(30, 1),
    fault: { at: 1, how: "rate-limit" },
  },
  "the ladder reaches its third step": { ...BASE, others: LADDER, hidden: 400 },
  "likes on both sides of the steps": {
    ...BASE,
    others: [99, 100, 9, 10, 0, 1, 11, 101, 2, ...sameLikes(30, 1000)],
    hidden: 400,
    lateThread: true,
    parts: 12,
  },
  "the first search answers 403": {
    ...BASE,
    others: sameLikes(60, 1000),
    parts: 5,
    hidden: 400,
    fault: { at: 1, how: "refused" },
  },
  "the second search answers 402": {
    ...BASE,
    others: sameLikes(60, 1000),
    parts: 5,
    hidden: 400,
    fault: { at: 2, how: "credits" },
  },
  "the third search answers 503": {
    ...BASE,
    others: LADDER,
    hidden: 400,
    fault: { at: 3, how: "unavailable" },
  },
  "the fourth search answers an unreadable page": {
    ...BASE,
    others: LADDER,
    hidden: 400,
    fault: { at: 4, how: "unreadable" },
  },
  "the second page of a small conversation answers 401": {
    ...BASE,
    others: sameLikes(30, 1),
    parts: 50,
    answers: 20,
    fault: { at: 2, how: "rejected" },
  },
  "the per-Item limit ends the read after the author's posts": {
    ...BASE,
    others: sameLikes(60, 1000),
    parts: 45,
    hidden: 400,
    item: 250_000,
  },
  "the limit cuts the last page of the ladder": {
    ...BASE,
    others: sameLikes(60, 1),
    hidden: 400,
    item: 400_000,
  },
  "the day's limit leaves less than a page": {
    ...BASE,
    others: sameLikes(60, 1),
    dayLeft: 90_000,
  },
  "a post with no replies": BASE,
  "a post with no replies under the smallest limit": { ...BASE, item: 100_000 },
  "a link to a reply": { ...BASE, others: sameLikes(5, 1), link: "reply" },
  "a small conversation of two pages": {
    ...BASE,
    others: sameLikes(30, 1),
    parts: 50,
    answers: 20,
  },
  "a small conversation of one page": { ...BASE, others: sameLikes(30, 1), parts: 5 },
  "the day's limit leaves exactly the first lookup": {
    ...BASE,
    others: sameLikes(5, 1),
    dayLeft: 60_000,
  },
  "the per-Item limit leaves exactly 10 replies": {
    ...BASE,
    others: sameLikes(30, 1),
    item: 165_000,
  },
  "the day's limit leaves exactly 10 of the author's posts": {
    ...BASE,
    others: sameLikes(60, 1000),
    parts: 45,
    hidden: 400,
    dayLeft: 65_000,
  },
  "the conversation counts exactly 100 replies": {
    ...BASE,
    others: sameLikes(99, 0),
    parts: 1,
  },
  "the first page of a small conversation holds exactly 40 replies": {
    ...BASE,
    others: sameLikes(50, 1),
    parts: 60,
    lateThread: true,
  },
  "the first step of the ladder holds exactly 40 replies": {
    ...BASE,
    others: [...sameLikes(40, 100), ...sameLikes(20, 1)],
    hidden: 400,
  },
  "the limit cuts the first step of the ladder at exactly 40 replies": {
    ...BASE,
    others: sameLikes(60, 1000),
    hidden: 400,
    item: 620_000,
  },
  "30 late author posts and 20 replies under 0.62 USD": {
    ...BASE,
    others: sameLikes(20, 1),
    parts: 30,
    lateThread: true,
    item: 620_000,
  },
  "60 late author posts and 1 reply under 0.40 USD": {
    ...BASE,
    others: [1],
    parts: 60,
    lateThread: true,
    item: 400_000,
  },
  "60 author posts, 45 answers and 45 liked replies under 10 USD": {
    ...BASE,
    others: sameLikes(45, 100),
    parts: 60,
    answers: 45,
    answerLikes: 1000,
    hidden: 400,
  },
  "the money left after the author's page is below a page of replies": {
    ...BASE,
    others: sameLikes(60, 1),
    hidden: 400,
    item: 150_000,
  },
  "a stopped refresh finds fewer replies and a later one replaces them": {
    ...BY_ONE_HUNDRED,
    refreshes: [
      { world: "same", answered: false, renamed: false, fault: { at: 2, how: "rate-limit" } },
      { world: "same", answered: false, renamed: false, fault: null },
    ],
  },
  "a completed refresh finds fewer replies": {
    ...BY_ONE_HUNDRED,
    refreshes: [{ world: "fewer", answered: false, renamed: false, fault: null }],
  },
  "the earliest replies gain likes and the author's answers on a refresh": {
    ...BASE,
    others: sameLikes(50, 100),
    hidden: 400,
    refreshes: [{ world: "same", answered: true, renamed: false, fault: null }],
  },
  "a refresh finds fewer replies of other people and more answers": {
    ...BASE,
    others: sameLikes(50, 100),
    hidden: 400,
    refreshes: [{ world: "fewer", answered: true, renamed: false, fault: null }],
  },
  "40 replies and 32 answers of 24,000 bytes each under 1 USD": {
    ...BASE,
    others: sameLikes(40, 100),
    answers: 32,
    hidden: 400,
    bulk: true,
    item: 1_000_000,
  },
  "a caller's Digest keeps the author's answer to a reply nobody liked": {
    ...BASE,
    others: [0, ...sameLikes(30, 10)],
    answers: 1,
    answerLikes: 1000,
    hidden: 0,
    pick: true,
  },
  "a refresh follows a caller's Digest": {
    ...BASE,
    others: [0, ...sameLikes(30, 10)],
    answers: 1,
    answerLikes: 1000,
    pick: true,
    refreshes: [{ world: "same", answered: false, renamed: false, fault: null }],
  },
  "a refresh follows a caller's Digest that names the answer to a liked reply": {
    ...BASE,
    others: [100, ...sameLikes(30, 10)],
    answers: 1,
    answerLikes: 1000,
    pick: true,
    refreshes: [{ world: "same", answered: false, renamed: false, fault: null }],
  },
  "the author changes the handle on a refresh": {
    ...BASE,
    others: sameLikes(5, 100),
    answers: 5,
    refreshes: [{ world: "same", answered: false, renamed: true, fault: null }],
  },
  "the author changes the handle and the refresh finds fewer replies": {
    ...BASE,
    others: sameLikes(10, 100),
    answers: 5,
    refreshes: [{ world: "fewer", answered: false, renamed: true, fault: null }],
  },
  "a caller replaces its Digest during the read": {
    ...BASE,
    others: [0, ...sameLikes(30, 10)],
    answers: 1,
    answerLikes: 1000,
    pick: true,
    swap: true,
  },
} as const satisfies Readonly<Record<string, History>>;

type CaseName = keyof typeof CASES;

const constructedFor = (names: ReadonlyArray<CaseName>, states: ReadonlyArray<string>) =>
  names.map((name) => ({
    name,
    enters: statesOf(resolve(CASES[name])).filter((state) => states.includes(state)),
    build: (): History => CASES[name],
  }));

const reachedOf = (plan: Readonly<Plan>, trace: ReadonlyArray<Observation>): Array<string> => [
  ...statesOf(plan),
  ...(owedOf(plan).reads.some(({ ending }) => ending !== "complete" && ending !== "limit")
    ? ["a failure was served"]
    : []),
  ...(seenOf(trace).some(({ note }) => note !== null) ? ["a note was shown"] : []),
];

const MEASURED = ["a failure was served", "a note was shown"] as const;

const within =
  (states: ReadonlyArray<string>) =>
  (plan: Readonly<Plan>, trace: ReadonlyArray<Observation>): Array<string> =>
    reachedOf(plan, trace).filter(
      (state) => states.includes(state) || MEASURED.some((measured) => measured === state),
    );

const HISTORIES = { arbitrary: history, fixedSeeds: [20_261_215] } as const;

const OTHERS_STATES = [
  "small conversation",
  "large conversation",
  "author wrote 40 or more",
  "author answered others",
  "third step of the ladder",
  "likes on both sides of a step",
  "limit leaves exactly the first lookup",
  "limit leaves exactly a page of 10 posts",
  "conversation counts exactly 100 replies",
] as const;

const withNote = (trace: ReadonlyArray<Observation>, change: (seen: Seen) => Seen, index = 0) => {
  const seen = seenOf(trace)[index];

  return seen === undefined
    ? undefined
    : trace.with(index, { checkpoint: "read", value: change(seen) });
};

oracleProperty<History, Owed, Plan>({
  id: "the read takes the replies of other people up to 40, whatever the author wrote",
  owns: [
    "src/features/x/core/x-api-plan.ts#nextRequest",
    "src/features/x/core/x-api-plan.ts#planned",
    "src/features/x/core/x-api-plan.ts#heldBack",
    "src/features/x/core/x-api-plan.ts#lastSearch",
    "src/features/x/core/x-api-plan.ts#cutByLimit",
    "src/features/x/core/x-api-plan.ts#smallConversation",
    "src/features/x/core/x-api-plan.ts#largeConversation",
    "src/features/x/core/x-api-plan.ts#search",
    "src/features/x/core/x-api-plan.ts#lookup",
    "src/features/x/core/x-api-map.ts#factsOf",
    "src/features/x/core/x-api-steps.ts#stoppedNoteOf",
    "src/features/x/core/x-api-stored.ts#storedOf",
    "src/features/x/core/x-api-read.ts#fetchedByXApi",
    "src/features/x/core/x-api-publish.ts#apiPublished",
  ],
  law: {
    statement:
      "For every conversation whose first post is pasted and every number of posts that its author wrote in it, the read takes the replies of other people that the pages of the documented plan hold, up to 40 of them, and the author's own posts in those pages, unless X fails an answer or the limits leave less than the least page.",
    authority:
      DECISION +
      ": only the replies of other people count toward the 40; the author's own posts never use them up. docs/architecture/fetchers.md, X API: a small conversation is read in one or two pages of its newest posts, a larger one as the author's page and then the replies with at least 100, 10 and 1 likes, each asked once, until 40 replies of other people are held; a page is as large as the money left allows, 10 posts at least. test/x-api-plan.test.ts: the same plan.",
    limits:
      "Replies with no like are not asked for in a conversation of more than 100 replies. Every reply answers the first post and holds text. The author's own posts are an unbroken thread and answers to the replies of others. No quoted post. A refresh whose first lookup the limits leave unpaid is not run.",
  },
  histories: {
    ...HISTORIES,
    runs: 4,
    states: [...OTHERS_STATES],
    measured: [...MEASURED],
    constructed: constructedFor(
      [
        "a thread of 45 posts and 60 replies with 1,000 likes",
        "a thread of 39 posts and 60 replies with 1,000 likes",
        "the author answers 40 people",
        "the author answers 40 people with 1,000 likes each and 60 others have 100",
        "a small conversation whose search answers 429",
        "the ladder reaches its third step",
        "likes on both sides of the steps",
        "a small conversation of two pages",
        "a small conversation of one page",
        "the day's limit leaves exactly the first lookup",
        "the per-Item limit leaves exactly 10 replies",
        "the day's limit leaves exactly 10 of the author's posts",
        "the conversation counts exactly 100 replies",
        "30 late author posts and 20 replies under 0.62 USD",
        "60 late author posts and 1 reply under 0.40 USD",
        "60 author posts, 45 answers and 45 liked replies under 10 USD",
      ],
      OTHERS_STATES,
    ),
  },
  resolve,
  model: owedOf,
  reached: within(OTHERS_STATES),
  driver: (plan, observe) => driven(plan, observe),
  check: (_plan, trace, owed) => eachRead("others", trace, owed, takes),
  calibrations: [
    {
      name: "the read took none of the replies of other people",
      law: "others",
      history: { constructed: "a thread of 45 posts and 60 replies with 1,000 likes" },
      corrupt: (trace) => withNote(trace, (seen) => ({ ...seen, takenOthers: [] })),
    },
    {
      name: "the read took none of the author's posts",
      law: "others",
      history: { constructed: "a thread of 45 posts and 60 replies with 1,000 likes" },
      corrupt: (trace) => withNote(trace, (seen) => ({ ...seen, takenAuthor: [] })),
    },
    {
      name: "the Item could not be read",
      law: "others",
      history: { constructed: "a small conversation of one page" },
      corrupt: (trace) =>
        withNote(trace, (seen) => ({ ...seen, unsettled: "the Item could not be read: 502" })),
    },
  ],
});

const STOPPED_STATES = [
  "no failure planned",
  "failure planned at search 1",
  "failure planned at search 2",
  "failure planned at search 3",
  "failure planned at search 4",
  "limit below a full page",
  "no search owed",
  "limit leaves exactly the first lookup",
  "limit leaves exactly a page of 10 posts",
  "exactly 40 replies of other people held",
  "author answered others",
  "a stopped refresh kept the saved thread",
  "a completed refresh found fewer replies",
  "a completed refresh replaced the thread",
  "a refresh answered the earliest replies",
  "replies of 24,000 bytes",
  "a Digest names an answer",
  "the author changed the handle on a refresh",
  "a refresh followed a caller's Digest",
  "a caller replaced its Digest during the read",
] as const;

oracleProperty<History, Owed, Plan>({
  id: "a read that ends early is shown as stopped, and every read stores what the cut keeps of what it took",
  owns: [
    "src/features/x/core/x-api-plan.ts#nextRequest",
    "src/features/x/core/x-api-plan.ts#planned",
    "src/features/x/core/x-api-plan.ts#heldBack",
    "src/features/x/core/x-api-plan.ts#lastSearch",
    "src/features/x/core/x-api-plan.ts#cutByLimit",
    "src/features/x/core/x-api-plan.ts#smallConversation",
    "src/features/x/core/x-api-plan.ts#largeConversation",
    "src/features/x/core/x-api-plan.ts#search",
    "src/features/x/core/x-api-plan.ts#lookup",
    "src/features/x/core/x-api-map.ts#factsOf",
    "src/features/x/core/x-api-steps.ts#stoppedNoteOf",
    "src/features/x/core/x-api-stored.ts#storedOf",
    "src/features/x/core/x-api-read.ts#fetchedByXApi",
    "src/features/x/core/x-api-publish.ts#apiPublished",
    "src/features/x/core/x-replies-ranked.ts#hasText",
    "src/features/x/core/x-replies-ranked.ts#clamped",
    "src/features/x/core/x-replies-ranked.ts#likesOf",
    "src/features/x/core/x-replies-ranked.ts#moreImportant",
    "src/features/x/core/x-replies-ranked.ts#likesShareCount",
    "src/features/x/core/x-replies-ranked.ts#withAncestors",
    "src/features/x/core/x-replies-ranked.ts#withAnswers",
    "src/features/x/core/x-replies-ranked.ts#plainReply",
    "src/features/x/core/x-replies-ranked.ts#keptIds",
    "src/features/x/core/x-replies-ranked.ts#rankedThread",
    "src/features/x/core/x-replies-ranked.ts#readApiThread",
    "src/features/x/core/x-api-stored.ts#pendingDigestOf",
    "src/features/x/core/x-api-stored.ts#pickedComments",
    "src/features/x/core/x-api-publish.ts#pendingDigestIs",
    "src/features/x/core/x-api-publish.ts#reselected",
    "src/features/x/core/x-stored-replies.ts#fewerXRepliesThanStored",
    "src/features/x/core/x-stored-replies.ts#holdsAtLeastStoredXReplies",
    "src/features/thread/core/thread-store.ts#repliesOf",
    "src/features/thread/core/thread-store.ts#sameAuthor",
    "src/features/thread/core/thread-store.ts#repliesFromOthers",
    "src/features/thread/core/thread-store.ts#storedReplies",
    "src/features/thread/core/thread-store.ts#holdsAtLeastStored",
    "src/features/thread/core/thread-store.ts#holdsAtLeastStoredFromOthers",
    "src/features/thread/core/thread-store.ts#storedReplyCount",
    "src/features/thread/core/thread-store.ts#fewerThanStored",
    "src/features/thread/core/thread-store.ts#fewerFromOthersThanStored",
  ],
  law: {
    statement:
      "For every read, if X fails or garbles an answer after the first post, or the limits end the read before the plan does, the Item's X note names the cause and the Item offers Try again; a read that ends complete shows no note. Every read, stopped or complete, stores the author's unbroken thread of the posts it took and the replies of other people that the cut keeps of the replies it took: at least 20 and at most 40, ranked by likes, with the author's answers to a kept reply. The cut keeps every reply that the caller's Digest names, with the reply it answers, and that Digest is the one pending when the read publishes. A refresh that took fewer comments than the Item stores, or fewer replies of other people than it stores, keeps the saved thread, with the note of the stop when it stopped and x-fewer-replies when it completed. A reply or an answer that holds 24,000 bytes of text is stored with the post and every other kept comment, with its whole text. An author who changes their handle between two reads is the same author.",
    authority:
      DECISION +
      ": a read that stops early is never stored or shown as a complete read, and only the replies of other people count toward the 40. docs/architecture/fetchers.md, Replies kept: the 80% likes rule, raised to X_REPLIES_MIN and cut at X_REPLIES_KEPT_MAX, ranked by likes, then by replies, then the older first, over the replies of other people only, raised again until the replies of other people that the Item stored are all held, with the author's answers kept with the reply they answer and every reply a Digest names kept with the reply it answers. The saved thread's replies are told apart from the author's by the author the Item saved, and the read's by the author of the read. X's search takes at least 10 posts a page (OpenAPI max_results, minimum 10), and X bills each post and user it returns, so the read ends when the limits leave less.",
    limits:
      "Only a failed or unreadable answer to a search, and the limits, end a read in these histories. A failed first lookup, and a quote lookup, are not generated. A reply has the first post as its parent, and an answer of the author has the reply it answers as its parent. A refresh that finds fewer replies is a conversation with half of the replies of other people. A refresh that answers the earliest replies gives 20 of them 10,000 likes and an answer of the author each. Only the first Paste of a history carries a Digest, and it names the first answer of the author. A history can have the first Paste carry a Digest that names another reply and a second Paste replace it with the one that names the answer while the first read publishes. A refresh can show the author under another handle.",
  },
  histories: {
    ...HISTORIES,
    runs: 4,
    states: [...STOPPED_STATES],
    measured: [...MEASURED],
    constructed: constructedFor(
      [
        "a thread of 45 posts and 60 replies with 1,000 likes",
        "the author answers 40 people with 1,000 likes each and 60 others have 100",
        "a small conversation whose search answers 429",
        "the first search answers 403",
        "the second search answers 402",
        "the third search answers 503",
        "the fourth search answers an unreadable page",
        "the second page of a small conversation answers 401",
        "the per-Item limit ends the read after the author's posts",
        "the limit cuts the last page of the ladder",
        "the day's limit leaves less than a page",
        "a post with no replies",
        "a post with no replies under the smallest limit",
        "the day's limit leaves exactly the first lookup",
        "the per-Item limit leaves exactly 10 replies",
        "the day's limit leaves exactly 10 of the author's posts",
        "the limit cuts the first step of the ladder at exactly 40 replies",
        "a small conversation of one page",
        "a small conversation of two pages",
        "30 late author posts and 20 replies under 0.62 USD",
        "60 late author posts and 1 reply under 0.40 USD",
        "60 author posts, 45 answers and 45 liked replies under 10 USD",
        "the money left after the author's page is below a page of replies",
        "a stopped refresh finds fewer replies and a later one replaces them",
        "a completed refresh finds fewer replies",
        "the earliest replies gain likes and the author's answers on a refresh",
        "a refresh finds fewer replies of other people and more answers",
        "40 replies and 32 answers of 24,000 bytes each under 1 USD",
        "a caller's Digest keeps the author's answer to a reply nobody liked",
        "a refresh follows a caller's Digest",
        "a refresh follows a caller's Digest that names the answer to a liked reply",
        "the author changes the handle on a refresh",
        "the author changes the handle and the refresh finds fewer replies",
        "a caller replaces its Digest during the read",
      ],
      STOPPED_STATES,
    ),
  },
  resolve,
  model: owedOf,
  reached: within(STOPPED_STATES),
  driver: (plan, observe) => driven(plan, observe),
  check: (_plan, trace, owed) => eachRead("stopped", trace, owed, judgeStopped),
  calibrations: [
    {
      name: "a read that X stopped shows no note",
      law: "stopped",
      history: { constructed: "the second search answers 402" },
      corrupt: (trace) => withNote(trace, (seen) => ({ ...seen, note: null })),
    },
    {
      name: "a post with no replies shows a note that names the limit",
      law: "stopped",
      history: { constructed: "a post with no replies under the smallest limit" },
      corrupt: (trace) =>
        withNote(trace, (seen) => ({ ...seen, note: "api-replies-over-limit", retry: "paste" })),
    },
    {
      name: "a read that the limit ended short shows no note",
      law: "stopped",
      history: {
        constructed: "the money left after the author's page is below a page of replies",
      },
      corrupt: (trace) => withNote(trace, (seen) => ({ ...seen, note: null, retry: null })),
    },
    {
      name: "the author's thread loses its first follow-up",
      law: "stopped",
      history: { constructed: "a thread of 45 posts and 60 replies with 1,000 likes" },
      corrupt: (trace) =>
        withNote(trace, (seen) => ({ ...seen, storedParts: seen.storedParts.slice(1) })),
    },
    {
      name: "the Item keeps no reply of other people when the author's answers rank first",
      law: "stopped",
      history: {
        constructed: "the author answers 40 people with 1,000 likes each and 60 others have 100",
      },
      corrupt: (trace) => withNote(trace, (seen) => ({ ...seen, storedReplies: [] })),
    },
    {
      name: "a stopped refresh offers no Try again",
      law: "stopped",
      history: {
        constructed: "a stopped refresh finds fewer replies and a later one replaces them",
      },
      corrupt: (trace) => withNote(trace, (seen) => ({ ...seen, retry: null }), 1),
    },
    {
      name: "a completed refresh that found fewer replies shows no note",
      law: "stopped",
      history: { constructed: "a completed refresh finds fewer replies" },
      corrupt: (trace) => withNote(trace, (seen) => ({ ...seen, note: null }), 1),
    },
    {
      name: "a refresh replaces 40 replies of other people with 20 and the answers",
      law: "stopped",
      history: {
        constructed: "the earliest replies gain likes and the author's answers on a refresh",
      },
      corrupt: (trace) =>
        withNote(trace, (seen) => ({ ...seen, storedReplies: seen.storedReplies.slice(0, 40) }), 1),
    },
    {
      name: "a refresh with fewer replies of other people and more answers replaces the thread",
      law: "stopped",
      history: { constructed: "a refresh finds fewer replies of other people and more answers" },
      corrupt: (trace) =>
        withNote(trace, (seen) => ({ ...seen, note: null, fetch: "ok", retry: null }), 1),
    },
    {
      name: "the Item loses its post when the replies hold 24,000 bytes each",
      law: "stopped",
      history: { constructed: "40 replies and 32 answers of 24,000 bytes each under 1 USD" },
      corrupt: (trace) =>
        withNote(trace, (seen) => ({
          ...seen,
          rootKept: false,
          storedReplies: [],
          fetch: "unreadable",
          note: "api-answer-unreadable",
        })),
    },
    {
      name: "the Digest keeps no comment although it names an answer that the read took",
      law: "stopped",
      history: {
        constructed: "a caller's Digest keeps the author's answer to a reply nobody liked",
      },
      corrupt: (trace) => withNote(trace, (seen) => ({ ...seen, keptIds: [] })),
    },
    {
      name: "a refresh after a caller's Digest stores the replies of both generations",
      law: "stopped",
      history: { constructed: "a refresh follows a caller's Digest" },
      corrupt: (trace) =>
        withNote(trace, (seen) => ({ ...seen, storedReplies: [...seen.storedReplies, "1"] }), 1),
    },
    {
      name: "a refresh after the author changed the handle is refused",
      law: "stopped",
      history: { constructed: "the author changes the handle on a refresh" },
      corrupt: (trace) =>
        withNote(
          trace,
          (seen) => ({ ...seen, fetch: "unreadable", note: "x-fewer-replies", retry: null }),
          1,
        ),
    },
    {
      name: "a refresh deletes the comments of the earlier generation and the Digest keeps none",
      law: "stopped",
      history: {
        constructed: "a refresh follows a caller's Digest that names the answer to a liked reply",
      },
      corrupt: (trace) => withNote(trace, (seen) => ({ ...seen, keptIds: [] }), 1),
    },
    {
      name: "a refresh stores the replies with the author, the score and the parent of another reply",
      law: "stopped",
      history: { constructed: "a refresh follows a caller's Digest" },
      corrupt: (trace) =>
        withNote(
          trace,
          (seen) => ({
            ...seen,
            storedRows: seen.storedRows.map((row) =>
              row.replace(/^(\d+):[^:]*:[^:]*:[^=]*/u, "$1:wrong_author:-99:"),
            ),
          }),
          1,
        ),
    },
    {
      name: "the Digest that replaced the first one keeps no comment",
      law: "stopped",
      history: { constructed: "a caller replaces its Digest during the read" },
      corrupt: (trace) => withNote(trace, (seen) => ({ ...seen, keptIds: [] })),
    },
    {
      name: "a long reply is stored as its first 57 bytes",
      law: "stopped",
      history: { constructed: "40 replies and 32 answers of 24,000 bytes each under 1 USD" },
      corrupt: (trace) =>
        withNote(trace, (seen) => ({
          ...seen,
          storedRows: seen.storedRows.map((entry) => entry.replace(/=\d+\|.*$/u, "=57||")),
        })),
    },
    {
      name: "the read makes no progress",
      law: "stopped",
      history: { constructed: "a small conversation of one page" },
      corrupt: (trace) =>
        withNote(trace, (seen) => ({
          ...seen,
          unsettled: "no progress: the Instance opened 20000 database calls for one read",
        })),
    },
  ],
});

const SPEND_STATES = [
  "no search owed",
  "limit below a full page",
  "a failure planned",
  "no failure planned",
  "exactly 40 replies of other people held",
] as const;

oracleProperty<History, Owed, Plan>({
  id: "the read sends the searches of the plan within the limits and records what X's answers cost",
  owns: [
    "src/features/x/core/x-api-plan.ts#nextRequest",
    "src/features/x/core/x-api-plan.ts#planned",
    "src/features/x/core/x-api-plan.ts#heldBack",
    "src/features/x/core/x-api-plan.ts#lastSearch",
    "src/features/x/core/x-api-plan.ts#cutByLimit",
    "src/features/x/core/x-api-plan.ts#smallConversation",
    "src/features/x/core/x-api-plan.ts#largeConversation",
    "src/features/x/core/x-api-plan.ts#search",
    "src/features/x/core/x-api-plan.ts#lookup",
    "src/features/x/core/x-api-map.ts#factsOf",
    "src/features/x/core/x-api-steps.ts#stoppedNoteOf",
    "src/features/x/core/x-api-stored.ts#storedOf",
    "src/features/x/core/x-api-read.ts#fetchedByXApi",
    "src/features/x/core/x-api-publish.ts#apiPublished",
  ],
  law: {
    statement:
      "For every read, no request asks for more than the per-Item limit and the day's limit leave, the searches are those of the documented plan, the spend that the Instance records for the Item and the day is what X's answers cost, and a post with no replies, or a link to a reply, sends no search.",
    authority:
      "docs/architecture/fetchers.md, Spend limits and the counter: X bills each post and each user an answer returns, 0.005 and 0.01 USD, and the Instance counts every request; an answer that is not a 2xx or 4xx, or cannot be read, counts at its request's worst case. docs/architecture/fetchers.md, X API: only a link to a conversation's first post reads replies; a small conversation is read in one page of its newest posts and a second page only when X holds more and fewer than 40 replies of other people are in; a larger one is read as the author's page, then the replies with at least 100, 10 and 1 likes, each asked once, until 40 are held; a page is as large as the money left allows, 10 posts at least.",
    limits:
      "Prices are the contract's per-post and per-user prices; a page of the author's posts returns no users. The first lookup is counted at what it returned. No quote lookup. A refresh pays from what the Item and the day have left.",
  },
  histories: {
    ...HISTORIES,
    runs: 3,
    states: [...SPEND_STATES],
    measured: [...MEASURED],
    constructed: constructedFor(
      [
        "a post with no replies",
        "a link to a reply",
        "the third search answers 503",
        "the fourth search answers an unreadable page",
        "the per-Item limit ends the read after the author's posts",
        "the day's limit leaves less than a page",
        "a thread of 45 posts and 60 replies with 1,000 likes",
        "the first page of a small conversation holds exactly 40 replies",
        "the first step of the ladder holds exactly 40 replies",
        "the limit cuts the first step of the ladder at exactly 40 replies",
        "a small conversation of one page",
        "a small conversation of two pages",
        "30 late author posts and 20 replies under 0.62 USD",
        "60 late author posts and 1 reply under 0.40 USD",
        "60 author posts, 45 answers and 45 liked replies under 10 USD",
        "a stopped refresh finds fewer replies and a later one replaces them",
      ],
      SPEND_STATES,
    ),
  },
  resolve,
  model: owedOf,
  reached: within(SPEND_STATES),
  driver: (plan, observe) => driven(plan, observe),
  check: (plan, trace, owed) => spendOf(plan, trace, owed),
  calibrations: [
    {
      name: "the Item's recorded spend is one micro too high",
      law: "spend",
      history: { constructed: "a thread of 45 posts and 60 replies with 1,000 likes" },
      corrupt: (trace) =>
        withNote(trace, (seen) => ({ ...seen, recordedItem: seen.recordedItem + 1 })),
    },
    {
      name: "the read sends its first search twice",
      law: "spend",
      history: { constructed: "a thread of 45 posts and 60 replies with 1,000 likes" },
      corrupt: (trace) =>
        withNote(trace, (seen) => ({
          ...seen,
          searches: seen.searches + 1,
          charged: seen.charged + 500_000,
        })),
    },
  ],
});
