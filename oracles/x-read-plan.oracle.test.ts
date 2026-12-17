/* oxlint-disable threadsift/no-comments, eslint/max-lines, typescript/prefer-readonly-parameter-types -- An oracle states each law as prose above its code, in one file that holds its model, driver and check, and its parameters are the test Instance and the framework's Observation. */
/*
This oracle owns what one pasted X link makes the X API reader take from X, and
what the Item then says about it: which replies and posts of the author it
keeps, how far the read goes within the limits, and whether the Item shows
that the read stopped early. It owns the request plan, nextRequest in
src/features/x/core/x-api-plan.ts, and the reader that carries it out,
fetchedByXApi in src/features/x/core/x-api-read.ts, with what each calls.

    paste x.com/reader_one/status/<first post>   // → the Item holds the post, the author's own posts and the replies of other people that the read took, up to 40 of them
    X answers 429 to the second search           // → the Item holds what the first search gave, and its note says that replies were not read
    the per-Item limit leaves less than a page   // → the same note, naming the limit
    a post with no replies, or a link to a reply // → no search is sent

A conversation of 465 replies holds a thread of 45 posts that its author wrote
and 60 replies of other people with up to 1,000 likes. How many of the 60 does
the Item keep? Every post of the thread is a reply too, so a count that adds
them reads 46 after the author's search, and the read stops there with none.

The reader works in two sizes. A conversation that its first post says holds at
most 100 replies is read in one or two pages of its newest posts. A larger one
is read as the author's own posts first, then as the replies of other people
with at least 100, then at least 10, then at least 1 like, until 40 of them are
held. A search waits one second after the one before it. X bills each post and
each user that an answer returns, so a read that stops keeps what it took and
asks for nothing more. It stops when X fails or garbles an answer, and when the
per-Item limit or the day's limit leaves no room for a search page of 10
posts, the least that X's search takes, or leaves a page shorter than the
read needs.

Others' replies: for every conversation whose first post is pasted, the read
takes the replies of other people, all that X holds up to 40, however many
posts the author wrote, unless X fails an answer or the limits leave less than
a full page, and the Item stores at least 20 of the replies with a like that
the read took. Stopped
reads: a read that ends before that, or before the author's posts are in,
shows it in the Item's X note and offers Try again, keeps everything it took,
and a read that ends complete shows no note. Spend: no request asks for more
than the limits leave, the spend the Instance records is what X's answers
cost, and a post with no replies, or a link to a reply, sends no search.

The model reads the generated conversation only: its replies and their likes,
the author's posts, what X counts, and the limits. The driver runs a real
Instance on its own database whose X address is a loopback server that serves
literal answers made from that conversation, newest first, in pages, with
min_likes and start_time. The server fails the search that the history names,
and counts every post and user it sends. The driver then reads the Item and
the spend rows. No call leaves the machine.

Limits: when nothing is missing and the limits leave less than a full page, the
note may name the limit or be absent, because a page that the limits shortened
may have held nothing more; no quoted post, so the quote lookups are not judged; the first lookup
never fails; every reply of another person answers the first post and holds
text; a conversation of at most 100 replies holds at most 200 posts. The day's
limit is read once, so a read that crosses 00:00 UTC is not judged.
*/
import { AssertionError } from "node:assert";

import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { array, boolean, constant, constantFrom, integer, nat, oneof, record } from "fast-check";
import { z } from "zod";

import { X_REPLIES_KEPT_MAX, X_REPLIES_MIN } from "../src/core/contract/limits.ts";
import { X_API_POST_MICROS, X_API_USER_MICROS } from "../src/core/contract/x-api-contract.ts";
import { Instance, SECRET_KEY } from "../test/instance.ts";
import { until } from "../test/library-fixtures.ts";
import {
  AUTHOR_HANDLE,
  LOOKUP_WORST_MICROS,
  ROOT_TEXT,
  declaredOf,
  worldOf,
} from "./x-conversation.ts";
import type { Spec } from "./x-conversation.ts";
import { FAILURES, startLoopback } from "./x-loopback.ts";
import type { Failure, Fault, Served } from "./x-loopback.ts";

const DECISION = "Decision by Omer Faruk Oruc (GitHub OmerFarukOruc), 2026-12-16";

const SMALL_REPLIES = 100;
const FULL_PAGE = 100;
const SMALLEST_PAGE = 10;
const LIKES_STEPS = [100, 10, 1] as const;
const ROOT_MICROS = X_API_POST_MICROS + X_API_USER_MICROS;
const AUTHOR_PAGE_MICROS = SMALLEST_PAGE * X_API_POST_MICROS;
const REPLIES_PAGE_MICROS = FULL_PAGE * ROOT_MICROS;
const REPLIES_SMALLEST_MICROS = SMALLEST_PAGE * ROOT_MICROS;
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

const STOPPED_NOTE = {
  "rate-limit": "api-replies-rate-limited",
  credits: "api-replies-out-of-credits",
  refused: "api-replies-refused",
  rejected: "api-replies-refused",
  unavailable: "api-replies-unanswered",
  unreadable: "api-replies-unanswered",
} as const satisfies Readonly<Record<Failure, string>>;

const LIMIT_NOTE = "api-replies-over-limit";

interface History {
  readonly others: ReadonlyArray<number>;
  readonly parts: number;
  readonly answers: number;
  readonly lateThread: boolean;
  readonly hidden: number;
  readonly link: "first" | "reply";
  readonly item: number;
  readonly dayLeft: number;
  readonly fault: Fault | null;
}

interface Plan {
  readonly spec: Spec;
  readonly item: number;
  readonly dayLimit: number;
  readonly daySpent: number;
  readonly fault: Fault | null;
}

/*
The grammar. The likes of a reply sit on both sides of each step of the ladder,
and the author's own posts run from none to 60 with the lengths around 40 over
-represented. A reply count that X reports can hold replies that search never
returns, which is how a conversation of a few visible replies reads as large.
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

const history = record({
  others: array(constantFrom(...LIKES), { minLength: 0, maxLength: 110 }),
  parts: authorPosts,
  answers: nat(45),
  lateThread: boolean(),
  hidden: constantFrom(0, 0, 40, 400),
  link: constantFrom("first" as const, "first" as const, "first" as const, "reply" as const),
  item: oneof(constantFrom(...ITEM_LIMITS), constantFrom(NO_LIMIT, NO_LIMIT)),
  dayLeft: oneof(constantFrom(...DAY_ROOMS), constantFrom(WIDE_DAY, WIDE_DAY)),
  fault,
});

function resolve(raw: Readonly<History>): Plan {
  const answers = Math.min(raw.answers, raw.others.length);
  const spec: Spec = {
    others: raw.others,
    parts: raw.parts,
    answers,
    lateThread: raw.lateThread,
    hidden: raw.hidden,
    link: raw.others.length === 0 ? "first" : raw.link,
  };
  const dayLimit = Math.max(raw.item, MIN_DAY_LIMIT, raw.dayLeft);

  return { spec, item: raw.item, dayLimit, daySpent: dayLimit - raw.dayLeft, fault: raw.fault };
}

/*
The model. It reads the plan only. X holds every reply of other people in a
conversation that its first post counts at 100 or fewer, and holds those with
at least one like in a larger one, because the large read asks for no less
than one like. The read owes the 40 first replies of those, and the author's
own posts in a large conversation, which are asked for apart. A link to a
reply and a post that counts no replies owe nothing.
*/
interface Owed {
  readonly reads: boolean;
  readonly large: boolean;
  readonly others: number;
  readonly author: number;
  readonly searches: number;
  readonly authorCut: boolean;
}

const roomOf = (plan: Readonly<Plan>): number => Math.min(plan.item, plan.dayLimit - plan.daySpent);

const likedAtLeast = (spec: Readonly<Spec>, likes: number): number =>
  spec.others.filter((held) => held >= likes).length;

/*
The most searches the rule sends when the limits are wide and X fails nothing.
A small conversation is one page of its newest posts, and a second page only
when X holds more posts than the first one and the first holds fewer than 40
replies of other people. A large one is the author's page, then the replies
with 100, 10 and 1 likes until 40 are held, a page of each at most.
*/
function searchesOf(spec: Readonly<Spec>, large: boolean): number {
  if (large) {
    const reaching = LIKES_STEPS.findIndex(
      (likes) => Math.min(FULL_PAGE, likedAtLeast(spec, likes)) >= X_REPLIES_KEPT_MAX,
    );

    return 1 + (reaching === -1 ? LIKES_STEPS.length : reaching + 1);
  }

  const { posts } = worldOf(spec);
  const newest = posts.slice(-FULL_PAGE).filter(({ role }) => role === "other").length;

  return posts.length > FULL_PAGE && newest < X_REPLIES_KEPT_MAX ? 2 : 1;
}

function owedOf(plan: Readonly<Plan>): Owed {
  const { spec } = plan;
  const declared = declaredOf(spec);

  if (spec.link === "reply" || declared === 0) {
    return { reads: false, large: false, others: 0, author: 0, searches: 0, authorCut: false };
  }

  const large = declared > SMALL_REPLIES;
  const held = large ? likedAtLeast(spec, 1) : spec.others.length;
  const authorPage = Math.min(
    FULL_PAGE,
    Math.floor((roomOf(plan) - ROOT_MICROS) / X_API_POST_MICROS),
  );

  return {
    reads: true,
    large,
    others: Math.min(X_REPLIES_KEPT_MAX, held),
    author: large ? spec.parts + spec.answers : 0,
    searches: searchesOf(spec, large),
    authorCut: large && authorPage >= SMALLEST_PAGE && spec.parts + spec.answers + 1 > authorPage,
  };
}

const SeenSchema = z.object({
  unsettled: z.string().nullable(),
  failure: z.enum(FAILURES).nullable(),
  searches: z.number(),
  takenOthers: z.number(),
  takenAuthor: z.number(),
  charged: z.number(),
  overrun: z.string().nullable(),
  recordedItem: z.number(),
  recordedDay: z.number(),
  note: z.string().nullable(),
  retry: z.string().nullable(),
  fetch: z.string().nullable(),
  takenLiked: z.number(),
  storedLiked: z.number(),
  rootKept: z.boolean(),
});

type Seen = z.infer<typeof SeenSchema>;

const seenOf = (trace: ReadonlyArray<Observation>): Seen | undefined =>
  trace.flatMap((seen) => (seen.checkpoint === "read" ? [SeenSchema.parse(seen.value)] : []))[0];

const leftOf = (plan: Readonly<Plan>, seen: Readonly<Seen>): number =>
  Math.min(plan.item, plan.dayLimit - plan.daySpent) - seen.charged;

type Missing = "others" | "author" | null;

function missingOf(owed: Readonly<Owed>, seen: Readonly<Seen>): Missing {
  if (seen.takenOthers < owed.others) return "others";

  return owed.large && seen.takenAuthor < owed.author ? "author" : null;
}

const PAGE_OF = { others: REPLIES_SMALLEST_MICROS, author: AUTHOR_PAGE_MICROS } as const;

/*
The driver. One history is one Instance and one loopback server. It saves the
token, the reader, the limits and the day's earlier spend through the routes
and the table the Settings screen writes, pastes the link, and waits until the
Item shows a result or a job has failed or waits for a later day. An Item that
cannot settle is recorded as unsettled, never thrown, so a planted fault in
the reader is judged by a law and is not a crash. It reads the Item and the
spend rows once the Item has settled.
*/
const SavedSchema = z.object({ item: z.object({ id: z.number() }) });

const JOB_THREW = "select count(*) as n from jobs where item_id = ? and attempts > 0";

type Detail = Awaited<ReturnType<Instance["detail"]>>;

function whyUnsettled(instance: Instance, item: Readonly<Detail>): string | null {
  if (instance.database.count(JOB_THREW, item.id) > 0) return "a job threw and waits to retry";

  if (item.wait !== null) return "the Item waits: " + item.wait.reason;

  return item.status === "failed" ? "the Item failed: " + item.reason : null;
}

async function settled(instance: Instance, id: number): Promise<string | null> {
  try {
    const { why } = await until(
      "Item " + String(id) + " shows a result",
      async () => {
        const item = await instance.detail(id);

        return { why: whyUnsettled(instance, item), shown: item.status !== "processing" };
      },
      ({ why: reason, shown }) => reason !== null || shown,
      60_000,
    );

    return why;
  } catch (cause) {
    if (cause instanceof AssertionError) return cause.message;

    throw cause;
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
const KEPT_LIKED =
  "select count(*) as n from thread_comments where item_id = ? and kind = 'comment' and author is not ? and score >= 1";

async function readOf(
  instance: Instance,
  plan: Readonly<Plan>,
  served: Served,
  linkId: string,
): Promise<Seen> {
  const { item } = await instance.read("POST", "/api/items", SavedSchema, {
    url: "https://x.com/" + AUTHOR_HANDLE + "/status/" + linkId,
  });
  const unsettled = await settled(instance, item.id);
  const detail = await instance.detail(item.id);

  return {
    unsettled,
    failure: served.failure,
    searches: served.searches,
    takenOthers: served.others.size,
    takenAuthor: served.author.size,
    charged: served.spent,
    overrun: served.overrun,
    recordedItem: instance.database.count(SPENT_ON_ITEM, item.id),
    recordedDay: instance.database.count(SPENT_ON_DAY),
    note: detail.xNote,
    retry: detail.retry,
    fetch: detail.fetch,
    takenLiked: served.liked.size,
    storedLiked: instance.database.count(KEPT_LIKED, item.id, AUTHOR_HANDLE),
    rootKept: (detail.postText ?? "").startsWith(ROOT_TEXT),
  };
}

async function driven(
  plan: Readonly<Plan>,
  observe: (checkpoint: string, value: Seen) => void,
): Promise<void> {
  const room = { item: plan.item, day: plan.dayLimit - plan.daySpent };
  const server = await startLoopback(plan.spec, plan.fault, room);

  try {
    const instance = await Instance.start({ secretKey: SECRET_KEY, xApiOrigin: server.url });

    try {
      await instance.setUp();
      await configured(instance, plan);
      observe("read", await readOf(instance, plan, server.served, server.linkId));
    } finally {
      await instance.close();
    }
  } finally {
    await server.stop();
  }
}

const failed = (law: string, message: string): Verdict => violation("read", message, law);

function keptVerdict(law: string, seen: Readonly<Seen>): Verdict | undefined {
  const owed = Math.min(seen.takenLiked, X_REPLIES_MIN);

  return seen.storedLiked < owed
    ? failed(
        law,
        String(seen.storedLiked) +
          " replies of other people with a like stored of the " +
          String(seen.takenLiked) +
          " the read took",
      )
    : undefined;
}

function takesOthers(
  plan: Readonly<Plan>,
  trace: ReadonlyArray<Observation>,
  owed: Readonly<Owed>,
): Verdict {
  const seen = seenOf(trace);

  if (seen === undefined) return failed("others", "the driver recorded no read");

  if (seen.unsettled !== null) {
    return failed("others", "the Item did not settle: " + seen.unsettled);
  }

  const left = leftOf(plan, seen);

  if (seen.takenOthers < owed.others && seen.failure === null && left >= REPLIES_SMALLEST_MICROS) {
    return failed(
      "others",
      "the read took " +
        String(seen.takenOthers) +
        " of the " +
        String(owed.others) +
        " replies of other people that X holds, with " +
        String(left) +
        " micros left",
    );
  }

  return keptVerdict("others", seen) ?? pass;
}

const noteOwed = (
  seen: Readonly<Seen>,
  owed: Readonly<Owed>,
  missing: Missing,
  left: number,
): string | null => {
  if (seen.failure !== null) return STOPPED_NOTE[seen.failure];

  if (missing !== null || owed.authorCut) return LIMIT_NOTE;

  const cutShort =
    seen.note === LIMIT_NOTE && left < REPLIES_PAGE_MICROS && seen.takenOthers < X_REPLIES_KEPT_MAX;

  return cutShort ? LIMIT_NOTE : null;
};

function keptStop(seen: Readonly<Seen>): Verdict | undefined {
  if (seen.retry !== "paste" || seen.fetch !== "ok" || !seen.rootKept) {
    return failed(
      "stopped",
      "a stopped read offers retry " +
        String(seen.retry) +
        ", fetch " +
        String(seen.fetch) +
        ", root kept " +
        String(seen.rootKept),
    );
  }

  return keptVerdict("stopped", seen);
}

function roomVerdict(seen: Readonly<Seen>, missing: Missing, left: number): Verdict | undefined {
  return seen.failure === null && missing !== null && left >= PAGE_OF[missing]
    ? failed(
        "stopped",
        "the read ended with " +
          String(left) +
          " micros left and the " +
          missing +
          " posts not all taken",
      )
    : undefined;
}

function stoppedVerdict(
  plan: Readonly<Plan>,
  trace: ReadonlyArray<Observation>,
  owed: Readonly<Owed>,
): Verdict {
  const seen = seenOf(trace);

  if (seen === undefined) return failed("stopped", "the driver recorded no read");

  if (seen.unsettled !== null) {
    return failed("stopped", "the Item did not settle: " + seen.unsettled);
  }

  const missing = missingOf(owed, seen);
  const left = leftOf(plan, seen);
  const note = noteOwed(seen, owed, missing, left);

  return (
    roomVerdict(seen, missing, left) ??
    differs(
      "read",
      "stopped",
      seen.note,
      note,
      "the Item's X note is not what the end of the read owes",
    ) ??
    (note === null ? undefined : keptStop(seen)) ??
    pass
  );
}

function spendVerdict(
  plan: Readonly<Plan>,
  trace: ReadonlyArray<Observation>,
  owed: Readonly<Owed>,
): Verdict {
  const seen = seenOf(trace);

  if (seen === undefined) return failed("spend", "the driver recorded no read");

  if (seen.unsettled !== null) return failed("spend", "the Item did not settle: " + seen.unsettled);

  if (seen.overrun !== null) return failed("spend", "a request passed the limits: " + seen.overrun);

  if (!owed.reads && seen.searches > 0) {
    return failed("spend", String(seen.searches) + " searches for a post that owes none");
  }

  if (seen.searches > owed.searches) {
    return failed(
      "spend",
      String(seen.searches) + " searches where the rule sends at most " + String(owed.searches),
    );
  }

  return (
    differs(
      "read",
      "spend",
      seen.recordedItem,
      seen.charged,
      "the Item's recorded spend is not what X's answers cost",
    ) ??
    differs(
      "read",
      "spend",
      seen.recordedDay,
      plan.daySpent + seen.charged,
      "the day's recorded spend is not what X's answers cost",
    ) ??
    pass
  );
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

/*
A read holds exactly 40 replies of other people at a step when the first page
of a small conversation does, when one step of the ladder has exactly 40 of them,
or when the limit leaves room for exactly 40 after the author's page and some
more are behind.
*/
function exactlyForty(plan: Readonly<Plan>, owed: Readonly<Owed>): boolean {
  const { spec } = plan;

  if (!owed.reads) return false;

  if (!owed.large) {
    const { posts } = worldOf(spec);
    const newest = posts.slice(-FULL_PAGE).filter(({ role }) => role === "other").length;

    return posts.length > FULL_PAGE && newest === X_REPLIES_KEPT_MAX;
  }

  const pageRoom = roomOf(plan) - ROOT_MICROS;
  const authorPage = Math.min(FULL_PAGE, Math.floor(pageRoom / X_API_POST_MICROS), 1 + owed.author);
  const repliesRoom = pageRoom - authorPage * X_API_POST_MICROS;

  return (
    LIKES_STEPS.some((likes) => likedAtLeast(spec, likes) === X_REPLIES_KEPT_MAX) ||
    (Math.floor(repliesRoom / ROOT_MICROS) === X_REPLIES_KEPT_MAX &&
      likedAtLeast(spec, 1) > X_REPLIES_KEPT_MAX)
  );
}

function statesOf(plan: Readonly<Plan>): ReadonlyArray<string> {
  const owed = owedOf(plan);
  const { spec } = plan;
  const states: Array<string> = [];

  if (owed.reads) {
    states.push(owed.large ? "large conversation" : "small conversation");
  } else {
    states.push("no search owed");
  }

  if (owed.large && spec.parts + spec.answers >= X_REPLIES_KEPT_MAX) {
    states.push("author wrote 40 or more");
  }
  if (owed.large && spec.answers >= 1) states.push("author answered others");
  if (
    owed.large &&
    likedAtLeast(spec, 100) < X_REPLIES_KEPT_MAX &&
    likedAtLeast(spec, 10) < X_REPLIES_KEPT_MAX &&
    likedAtLeast(spec, 1) > 0
  ) {
    states.push("third step of the ladder");
  }
  if (bothSides(plan)) states.push("likes on both sides of a step");
  if (roomOf(plan) < REPLIES_PAGE_MICROS) states.push("limit below a full page");
  if (roomOf(plan) === LOOKUP_WORST_MICROS) states.push("limit leaves exactly the first lookup");
  if (owed.reads && roomOf(plan) - ROOT_MICROS === SMALLEST_PAGE * pricePerPost(owed)) {
    states.push("limit leaves exactly a page of 10 posts");
  }
  if (declaredOf(spec) === SMALL_REPLIES) states.push("conversation counts exactly 100 replies");
  if (exactlyForty(plan, owed)) states.push("exactly 40 replies of other people held");
  if (plan.fault === null) states.push("no failure planned");
  else states.push("failure planned at search " + String(plan.fault.at), "a failure planned");

  return states;
}

const BASE: History = {
  others: [],
  parts: 0,
  answers: 0,
  lateThread: false,
  hidden: 0,
  link: "first",
  item: NO_LIMIT,
  dayLeft: WIDE_DAY,
  fault: null,
};

const same = (count: number, likes: number): ReadonlyArray<number> =>
  Array.from({ length: count }, () => likes);

const LADDER = [...same(20, 100), ...same(10, 10), ...same(25, 1), ...same(10, 0)];

const CASES = {
  "a thread of 45 posts and 60 replies with 1,000 likes": {
    ...BASE,
    others: same(60, 1000),
    parts: 45,
    hidden: 400,
  },
  "a thread of 39 posts and 60 replies with 1,000 likes": {
    ...BASE,
    others: same(60, 1000),
    parts: 39,
    hidden: 400,
  },
  "the author answers 40 people": { ...BASE, others: same(50, 1000), answers: 40, hidden: 400 },
  "a small conversation whose search answers 429": {
    ...BASE,
    others: same(30, 1),
    fault: { at: 1, how: "rate-limit" },
  },
  "the ladder reaches its third step": { ...BASE, others: LADDER, hidden: 400 },
  "likes on both sides of the steps": {
    ...BASE,
    others: [99, 100, 9, 10, 0, 1, 11, 101, 2, ...same(30, 1000)],
    hidden: 400,
    lateThread: true,
    parts: 12,
  },
  "the first search answers 403": {
    ...BASE,
    others: same(60, 1000),
    parts: 5,
    hidden: 400,
    fault: { at: 1, how: "refused" },
  },
  "the second search answers 402": {
    ...BASE,
    others: same(60, 1000),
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
    others: same(30, 1),
    parts: 50,
    answers: 20,
    fault: { at: 2, how: "rejected" },
  },
  "the per-Item limit ends the read after the author's posts": {
    ...BASE,
    others: same(60, 1000),
    parts: 45,
    hidden: 400,
    item: 250_000,
  },
  "the limit cuts the last page of the ladder": {
    ...BASE,
    others: same(60, 1),
    hidden: 400,
    item: 400_000,
  },
  "the day's limit leaves less than a page": { ...BASE, others: same(60, 1), dayLeft: 90_000 },
  "a post with no replies": BASE,
  "a link to a reply": { ...BASE, others: same(5, 1), link: "reply" },
  "a small conversation of two pages": {
    ...BASE,
    others: same(30, 1),
    parts: 50,
    answers: 20,
  },
  "a small conversation of one page": { ...BASE, others: same(30, 1), parts: 5 },
  "the day's limit leaves exactly the first lookup": {
    ...BASE,
    others: same(5, 1),
    dayLeft: 60_000,
  },
  "the per-Item limit leaves exactly 10 replies": {
    ...BASE,
    others: same(30, 1),
    item: 165_000,
  },
  "the day's limit leaves exactly 10 of the author's posts": {
    ...BASE,
    others: same(60, 1000),
    parts: 45,
    hidden: 400,
    dayLeft: 65_000,
  },
  "the conversation counts exactly 100 replies": { ...BASE, others: same(99, 0), parts: 1 },
  "the first page of a small conversation holds exactly 40 replies": {
    ...BASE,
    others: same(50, 1),
    parts: 60,
    lateThread: true,
  },
  "the first step of the ladder holds exactly 40 replies": {
    ...BASE,
    others: [...same(40, 100), ...same(20, 1)],
    hidden: 400,
  },
  "the limit cuts the first step of the ladder at exactly 40 replies": {
    ...BASE,
    others: same(60, 1000),
    hidden: 400,
    item: 620_000,
  },
} as const satisfies Readonly<Record<string, History>>;

type CaseName = keyof typeof CASES;

const constructedFor = (names: ReadonlyArray<CaseName>, states: ReadonlyArray<string>) =>
  names.map((name) => ({
    name,
    enters: statesOf(resolve(CASES[name])).filter((state) => states.includes(state)),
    build: (): History => CASES[name],
  }));

const reachedOf = (plan: Readonly<Plan>, trace: ReadonlyArray<Observation>): Array<string> => {
  const seen = seenOf(trace);

  return [
    ...statesOf(plan),
    ...(seen?.failure === null || seen === undefined ? [] : ["a failure was served"]),
    ...(seen?.note === null || seen?.note === undefined ? [] : ["a note was shown"]),
  ];
};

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

const withNote = (trace: ReadonlyArray<Observation>, change: (seen: Seen) => Seen) => {
  const seen = seenOf(trace);

  return seen === undefined
    ? undefined
    : trace.with(0, { checkpoint: "read", value: change(seen) });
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
      "For every conversation whose first post is pasted and every number of posts that its author wrote in it, the read takes the replies of other people that X holds, up to 40, unless X fails an answer or the limits leave less than a full page, and the Item stores at least 20 of the replies with a like that it took.",
    authority:
      DECISION +
      ": only the replies of other people count toward the 40; the author's own posts never use them up. docs/architecture/fetchers.md, Replies kept: the cut keeps at least X_REPLIES_MIN and at most X_REPLIES_KEPT_MAX replies. test/x-api-plan.test.ts: a large conversation is read as the author's thread, then the replies with at least 100, 10 and 1 likes, until 40 replies are held.",
    limits:
      "Replies with no like are not asked for in a conversation of more than 100 replies. A reply with no like ties in the cut with the author's own posts that are not part of an unbroken thread, as a page that the limits shortened can hold, so only a reply with a like is judged as stored. Every reply answers the first post and holds text. No quoted post.",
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
        "a small conversation whose search answers 429",
        "the ladder reaches its third step",
        "likes on both sides of the steps",
        "a small conversation of two pages",
        "a small conversation of one page",
        "the day's limit leaves exactly the first lookup",
        "the per-Item limit leaves exactly 10 replies",
        "the day's limit leaves exactly 10 of the author's posts",
        "the conversation counts exactly 100 replies",
      ],
      OTHERS_STATES,
    ),
  },
  resolve,
  model: owedOf,
  reached: within(OTHERS_STATES),
  driver: (plan, observe) => driven(plan, observe),
  check: (plan, trace, owed) => takesOthers(plan, trace, owed),
  calibrations: [
    {
      name: "the read took none of the replies of other people",
      law: "others",
      history: { constructed: "a thread of 45 posts and 60 replies with 1,000 likes" },
      corrupt: (trace) =>
        withNote(trace, (seen) => ({ ...seen, takenOthers: 0, takenLiked: 0, storedLiked: 0 })),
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
] as const;

oracleProperty<History, Owed, Plan>({
  id: "a read that ends early is shown as stopped and keeps what it took",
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
      "For every read, if X fails or garbles an answer after the first post, or the limits end the read before it holds the author's posts and the replies it owes, the Item's X note names the cause, the Item offers Try again and keeps the post and everything the read took; every read that ends complete shows no note.",
    authority:
      DECISION +
      ": a read that stops early is never stored or shown as a complete read, and keeps what it read. X's search takes at least 10 posts a page (OpenAPI max_results, minimum 10), and X bills each post and user it returns, so the read ends when the limits leave less.",
    limits:
      "Only a failed or unreadable answer to a search, and the limits, end a read in these histories. A failed first lookup, and a quote lookup, are not generated.",
  },
  histories: {
    ...HISTORIES,
    runs: 4,
    states: [...STOPPED_STATES],
    measured: [...MEASURED],
    constructed: constructedFor(
      [
        "a thread of 45 posts and 60 replies with 1,000 likes",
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
        "the day's limit leaves exactly the first lookup",
        "the per-Item limit leaves exactly 10 replies",
        "the day's limit leaves exactly 10 of the author's posts",
        "the limit cuts the first step of the ladder at exactly 40 replies",
        "a small conversation of one page",
        "a small conversation of two pages",
      ],
      STOPPED_STATES,
    ),
  },
  resolve,
  model: owedOf,
  reached: within(STOPPED_STATES),
  driver: (plan, observe) => driven(plan, observe),
  check: (plan, trace, owed) => stoppedVerdict(plan, trace, owed),
  calibrations: [
    {
      name: "a read that X stopped shows no note",
      law: "stopped",
      history: { constructed: "the second search answers 402" },
      corrupt: (trace) => withNote(trace, (seen) => ({ ...seen, note: null })),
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
  id: "the read stays within the limits and records what X's answers cost",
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
      "For every read, no request asks for more than the per-Item limit and the day's limit leave, the spend that the Instance records for the Item and the day is what X's answers cost, no search follows once the read holds 40 replies of other people or the plan has asked for all it can, and a post with no replies, or a link to a reply, sends no search.",
    authority:
      "docs/architecture/fetchers.md, Spend limits and the counter: X bills each post and each user an answer returns, 0.005 and 0.01 USD, and the Instance counts every request; an answer that is not a 2xx or 4xx, or cannot be read, counts at its request's worst case. docs/architecture/fetchers.md, X API: only a link to a conversation's first post reads replies; a small conversation is read in one page of its newest posts and a second page only when X holds more and fewer than 40 replies of other people are in; a larger one is read as the author's page, then the replies with at least 100, 10 and 1 likes, each asked once, until 40 are held.",
    limits:
      "Prices are the contract's per-post and per-user prices. The first lookup is counted at what it returned. No quote lookup, no refresh of an Item. The bound on searches is the plan's rule written from the documents, with wide limits and no failure, and a read that the limits or X cut short sends fewer.",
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
      ],
      SPEND_STATES,
    ),
  },
  resolve,
  model: owedOf,
  reached: within(SPEND_STATES),
  driver: (plan, observe) => driven(plan, observe),
  check: (plan, trace, owed) => spendVerdict(plan, trace, owed),
  calibrations: [
    {
      name: "the Item's recorded spend is one micro too high",
      law: "spend",
      history: { constructed: "a thread of 45 posts and 60 replies with 1,000 likes" },
      corrupt: (trace) =>
        withNote(trace, (seen) => ({ ...seen, recordedItem: seen.recordedItem + 1 })),
    },
  ],
});
