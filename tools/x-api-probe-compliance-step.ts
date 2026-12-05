import { setTimeout as sleep } from "node:timers/promises";

import { z } from "zod";

import { withCleanup } from "../src/core/kernel/failure-log.ts";
import { parsedJson } from "../src/core/kernel/parsed-json.ts";
import { type PlannedRequest, recordNameOf } from "./x-api-probe-plan.ts";
import { type Sent, printSent } from "./x-api-probe-report.ts";
import { API_ORIGIN, type Answer, type Outgoing, sentWith } from "./x-api-probe-send.ts";
import { type Run, writeRecord } from "./x-api-probe-step.ts";

const POLL_MS = 20_000;
const DEADLINE_MS = 45 * 60_000;
const PROBLEM_CHARACTERS = 500;
const ACTIVE_JOB_CONFLICT = 409;
const ACTIVE_JOB_MESSAGE =
  "create answered 409: X allows one active tweets job, and an earlier run left one active; list it with GET /2/compliance/jobs and cancel it with DELETE /2/compliance/jobs/<id>, or let it finish";
const JOBS = `${API_ORIGIN}/2/compliance/jobs`;

const JobSchema = z.object({
  data: z.object({
    id: z.string().regex(/^\d{1,32}$/u),
    status: z.string(),
    upload_url: z.url().optional(),
    download_url: z.url().optional(),
  }),
});

const ResultSchema = z.looseObject({
  id: z.string(),
  action: z.string().optional(),
  reason: z.string().optional(),
  error: z.string().optional(),
});

type Result = z.infer<typeof ResultSchema>;

type Call = {
  readonly label: string;
  readonly afterMs: number;
  readonly status: number | null;
  readonly jobStatus: string | null;
  readonly problem: string | null;
};

type JobRead = {
  readonly finished: boolean;
  readonly why: string;
  readonly calls: readonly Call[];
  readonly results: readonly Result[];
};

class Unfinished extends Error {}

function ownUrl(label: string, url: string | undefined): string {
  if (url === undefined || new URL(url).origin !== API_ORIGIN)
    throw new Unfinished(`${label} gave no address on ${API_ORIGIN}`);
  return url;
}

function jobOf(label: string, status: number, text: string) {
  const job = parsedJson(JobSchema, text);

  if (job === null) throw new Unfinished(`${label} answered ${status} with no job`);
  return job.data;
}

type Answered = Extract<Answer, { kind: "answer" }>;

interface Wire {
  readonly calls: readonly Call[];
  readonly waitedMs: () => number;
  readonly send: (label: string, outgoing: Readonly<Outgoing>) => Promise<Answered>;
}

function wireOf(token: string): Wire {
  const started = Date.now();
  const calls: Call[] = [];

  return {
    calls,
    waitedMs: () => Date.now() - started,
    send: async (label, outgoing) => {
      const answer = await sentWith(outgoing, token);

      if (answer.kind === "no-answer") {
        calls.push({
          label,
          afterMs: Date.now() - started,
          status: null,
          jobStatus: null,
          problem: null,
        });
        throw new Unfinished(`${label} got no answer (${answer.errorClass})`);
      }
      const refused = answer.status < 200 || answer.status > 299;

      calls.push({
        label,
        afterMs: Date.now() - started,
        status: answer.status,
        jobStatus: refused ? null : (parsedJson(JobSchema, answer.text)?.data.status ?? null),
        problem: refused ? answer.text.slice(0, PROBLEM_CHARACTERS) : null,
      });
      if (answer.status === ACTIVE_JOB_CONFLICT && label === "create")
        throw new Unfinished(ACTIVE_JOB_MESSAGE);
      return answer;
    },
  };
}

async function polledUntilEnd(wire: Wire, id: string) {
  for (;;) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- The job is polled every 20 s until X ends it or the deadline passes.
    const answer = await wire.send("poll", { method: "GET", url: `${JOBS}/${id}` });
    const job = jobOf("poll", answer.status, answer.text);

    if (job.status === "complete") return job;
    if (job.status !== "created" && job.status !== "in_progress")
      throw new Unfinished(`the job ended ${job.status}`);
    if (wire.waitedMs() > DEADLINE_MS) throw new Unfinished("the job was not complete in 45 min");
    // oxlint-disable-next-line eslint/no-await-in-loop -- The job is polled every 20 s until X ends it or the deadline passes.
    await sleep(POLL_MS);
  }
}

async function resultsOf(wire: Wire, id: string, ids: readonly string[], url: string) {
  const upload = await wire.send("upload", {
    method: "PUT",
    url,
    body: { type: "text/plain", text: `${ids.join("\n")}\n` },
  });

  if (upload.status !== 200) throw new Unfinished(`the upload answered ${upload.status}`);
  const ended = await polledUntilEnd(wire, id);
  const download = await wire.send("download", {
    method: "GET",
    url: ownUrl("poll", ended.download_url),
  });

  return download.text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .flatMap((line) => {
      const result = parsedJson(ResultSchema, line);

      return result === null ? [] : [result];
    });
}

async function jobRead(token: string, ids: readonly string[]): Promise<JobRead> {
  const wire = wireOf(token);

  try {
    const created = await wire.send("create", {
      method: "POST",
      url: JOBS,
      body: {
        type: "application/json",
        text: JSON.stringify({ type: "tweets", name: "threadsift-probe-s7" }),
      },
    });
    const job = jobOf("create", created.status, created.text);
    const url = ownUrl("create", job.upload_url);
    let finished = false;
    const results = await withCleanup(
      { event: "x-api-probe-job-not-cancelled", fields: {} },
      async () => {
        const read = await resultsOf(wire, job.id, ids, url);

        finished = true;
        return read;
      },
      async () => {
        if (!finished) await wire.send("cancel", { method: "DELETE", url: `${JOBS}/${job.id}` });
      },
    );

    return {
      finished: true,
      why: `complete after ${Math.round(wire.waitedMs() / 1000)} s`,
      calls: wire.calls,
      results,
    };
  } catch (error) {
    if (!(error instanceof Unfinished)) throw error;
    return { finished: false, why: error.message, calls: wire.calls, results: [] };
  }
}

export async function complianceStep(
  run: Readonly<Run>,
  index: number,
  request: PlannedRequest,
): Promise<Sent> {
  const { input } = run.config;

  if (input.probe !== "S7") throw new Error("the compliance step belongs to probe S7");
  const read = await jobRead(run.token, input.postIds);
  const sent: Sent = {
    request,
    outcome: { kind: "job", finished: read.finished, why: read.why },
    reading: null,
    charged: request.worst,
    balanceMicros: null,
  };

  await writeRecord(
    run,
    recordNameOf(index, request),
    JSON.stringify(
      {
        sentIds: input.postIds.length,
        finished: read.finished,
        why: read.why,
        calls: read.calls,
        results: read.results,
      },
      null,
      2,
    ),
  );
  printSent(input.probe, index, sent);
  return sent;
}
