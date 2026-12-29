import { statusIdOf } from "../../../core/contract/links.ts";
import { pause } from "../../../core/contract/pause.ts";
import type { XApiLimits } from "../../../core/contract/x-api-contract.ts";
import { StatusIdSchema } from "../../../core/contract/x-wire.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import type { Fetched } from "../../source/core/details.ts";
import { factsOf } from "./x-api-map.ts";
import type { XApiReads } from "./x-api-map.ts";
import { nextRequest } from "./x-api-plan.ts";
import type { PlanFacts } from "./x-api-plan.ts";
import { roomFor, sent, spentBy } from "./x-api-send.ts";
import type { ReadPorts, Room, Run, Tally } from "./x-api-send.ts";
import { appliedStep, stoppedNoteOf, unaffordable } from "./x-api-steps.ts";
import type { Step } from "./x-api-steps.ts";
import { ANSWER_REFUSED, storedOf } from "./x-api-stored.ts";
import type { ApiRead } from "./x-api-stored.ts";

export type { ApiRead } from "./x-api-stored.ts";

const ROOM_PAUSE_MS = 1000;

const ROOM_PAUSES_MAX = 30;

interface Source {
  readonly itemId: number;
  readonly address: string;
}

type Next = Step | { readonly kind: "wait" };

function gainsBySettling(facts: Readonly<PlanFacts>, { left, leftOnceSettled }: Readonly<Room>) {
  const now = nextRequest(facts, left);
  const later = nextRequest(facts, leftOnceSettled);

  return (
    later.kind === "request" &&
    (now.kind !== "request" || now.request.worst.posts < later.request.worst.posts)
  );
}

async function stepOf(
  run: Readonly<Run>,
  tally: Readonly<Tally>,
  reads: Readonly<XApiReads>,
  mayWait: boolean,
): Promise<{ readonly step: Next; readonly tally: Tally }> {
  const room = await roomFor(run);

  const facts = factsOf(reads);

  if (mayWait && reads.root !== null && gainsBySettling(facts, room)) {
    return { step: { kind: "wait" }, tally };
  }

  const next = nextRequest(facts, room.left);

  if (next.kind === "done") return { step: { kind: "finished", why: "done" }, tally };

  const answered = next.kind === "request" ? await sent(run, tally, next.request) : null;

  if (next.kind !== "request" || answered === null) {
    return mayWait && next.kind === "request" && reads.root !== null
      ? { step: { kind: "wait" }, tally }
      : { step: unaffordable(reads, { day: room.day, micros: room.spentMicros }), tally };
  }

  return { step: appliedStep(reads, next.request, answered.sent.answer), tally: answered.tally };
}

async function readAll(run: Readonly<Run>, statusId: string) {
  let tally: Tally = { requests: 0, counted: { posts: 0, users: 0 }, lastSearchAt: null };
  let reads: XApiReads = { statusId, root: null, quotesAsked: [], quoteLookups: [], searches: [] };
  let pauses = 0;

  for (;;) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- each request depends on the answers before it.
    const next = await stepOf(run, tally, reads, pauses < ROOM_PAUSES_MAX);

    ({ tally } = next);

    if (next.step.kind === "wait") {
      pauses += 1;
      // oxlint-disable-next-line eslint/no-await-in-loop -- the reads that hold the room settle one after another.
      await pause(ROOM_PAUSE_MS, run.signal);
    } else if (next.step.kind === "read") {
      ({ reads } = next.step);
    } else {
      return { step: next.step, reads, tally };
    }
  }
}

export async function fetchedByXApi(
  ports: Readonly<ReadPorts>,
  source: Readonly<Source>,
  api: Readonly<{ token: string; limits: XApiLimits }>,
  signal: AbortSignal,
): Promise<ApiRead | Fetched> {
  const statusId = StatusIdSchema.safeParse(statusIdOf(source.address));

  if (!statusId.success) return ANSWER_REFUSED;

  const { step, reads, tally } = await readAll(
    { ports, itemId: source.itemId, token: api.token, ...api.limits, signal },
    statusId.data,
  );

  report("x-api-read", {
    requests: tally.requests,
    posts: tally.counted.posts,
    users: tally.counted.users,
    micros: spentBy(tally),
    ended: step.kind === "finished" ? step.why : step.fetched.status,
  });

  return step.kind === "ended"
    ? step.fetched
    : storedOf(ports.db, source.itemId, reads, stoppedNoteOf(step.why));
}
