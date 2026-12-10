import { setTimeout as sleep } from "node:timers/promises";

import { z } from "zod";

import {
  ComplianceJobAnswerSchema,
  cancelJobCall,
  complianceJobName,
  complianceResultsOf,
  createJobCall,
  downloadCall,
  ownPathOf,
  readJobCall,
  uploadCall,
} from "../src/core/contract/x-compliance-contract.ts";
import type {
  ComplianceCall,
  ComplianceJob,
  ComplianceResult,
} from "../src/core/contract/x-compliance-contract.ts";
import { withCleanup } from "../src/core/kernel/failure-log.ts";
import { parsedJson } from "../src/core/kernel/parsed-json.ts";
import { NO_COUNTS } from "./x-api-probe-cost.ts";
import { recordNameOf } from "./x-api-probe-plan.ts";
import type { PlannedRequest } from "./x-api-probe-plan.ts";
import { printSent } from "./x-api-probe-report.ts";
import type { Sent } from "./x-api-probe-report.ts";
import { API_ORIGIN, sentWith } from "./x-api-probe-send.ts";
import type { Answer, Outgoing } from "./x-api-probe-send.ts";
import { writeRecord } from "./x-api-probe-step.ts";
import type { Run } from "./x-api-probe-step.ts";

const POLL_MS = 20_000;
const DEADLINE_MS = 45 * 60_000;
const ACTIVE_JOB_CONFLICT = 409;
const ACTIVE_JOB_MESSAGE =
  "create answered 409: X allows one active tweets job, and an earlier run left one active; list it with GET /2/compliance/jobs and cancel it with DELETE /2/compliance/jobs/<id>, or let it finish";
const PROBLEM_NAME = /^[A-Za-z -]{1,64}$/u;

const ProblemSchema = z.looseObject({ type: z.string().optional(), title: z.string().optional() });

type Call = {
  readonly label: string;
  readonly afterMs: number;
  readonly status: number | null;
  readonly jobStatus: string | null;
  readonly problem: string | null;
};

type Kept = { readonly id: string; readonly action: string | null };

type JobRead = {
  readonly finished: boolean;
  readonly created: boolean;
  readonly why: string;
  readonly calls: ReadonlyArray<Call>;
  readonly results: ReadonlyArray<Kept>;
};

class Unfinished extends Error {}

function outgoingOf(call: Readonly<ComplianceCall>): Outgoing {
  const url = `${API_ORIGIN}${call.path}`;

  return "body" in call
    ? { method: call.method, url, body: call.body }
    : { method: call.method, url };
}

function ownPath(label: string, url: string | undefined): string {
  const path = ownPathOf(url, API_ORIGIN);

  if (path === null) throw new Unfinished(`${label} gave no address on ${API_ORIGIN}`);

  return path;
}

function jobOf(label: string, status: number, text: string): ComplianceJob {
  const job = parsedJson(ComplianceJobAnswerSchema, text);

  if (job === null) throw new Unfinished(`${label} answered ${status} with no job`);

  return job.data;
}

function problemNameOf(text: string): string {
  const problem = parsedJson(ProblemSchema, text);
  const type = problem?.type?.split("/").at(-1) ?? "";
  const title = problem?.title ?? "";

  if (/^[a-z-]{1,64}$/u.test(type)) return type;

  return PROBLEM_NAME.test(title) ? title : "unrecognized";
}

type Answered = Extract<Answer, { kind: "answer" }>;

interface Wire {
  readonly calls: ReadonlyArray<Call>;
  readonly waitedMs: () => number;
  readonly send: (label: string, call: Readonly<ComplianceCall>) => Promise<Answered>;
}

function wireOf(token: string): Wire {
  const started = Date.now();
  const calls: Array<Call> = [];

  return {
    calls,
    waitedMs: () => Date.now() - started,
    send: async (label, call) => {
      const answer = await sentWith(outgoingOf(call), token);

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
        jobStatus: refused
          ? null
          : (parsedJson(ComplianceJobAnswerSchema, answer.text)?.data.status ?? null),
        problem: refused ? problemNameOf(answer.text) : null,
      });
      if (answer.status === ACTIVE_JOB_CONFLICT && label === "create") {
        throw new Unfinished(ACTIVE_JOB_MESSAGE);
      }
      return answer;
    },
  };
}

async function polledUntilEnd(wire: Wire, id: string) {
  for (;;) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- The job is polled every 20 s until X ends it or the deadline passes.
    const answer = await wire.send("poll", readJobCall(id));
    const job = jobOf("poll", answer.status, answer.text);

    if (job.status === "complete") return job;
    if (job.status !== "created" && job.status !== "in_progress") {
      throw new Unfinished(`the job ended ${job.status}`);
    }
    if (wire.waitedMs() > DEADLINE_MS) throw new Unfinished("the job was not complete in 45 min");
    // oxlint-disable-next-line eslint/no-await-in-loop -- The job is polled every 20 s until X ends it or the deadline passes.
    await sleep(POLL_MS);
  }
}

function keptOf(result: Readonly<ComplianceResult>): Kept {
  return { id: result.id, action: result.action ?? null };
}

async function resultsOf(
  wire: Wire,
  id: string,
  ids: ReadonlyArray<string>,
  uploadPath: string,
): Promise<ReadonlyArray<Kept>> {
  const upload = await wire.send("upload", uploadCall(uploadPath, ids));

  if (upload.status !== 200) throw new Unfinished(`the upload answered ${upload.status}`);
  const ended = await polledUntilEnd(wire, id);
  const download = await wire.send("download", downloadCall(ownPath("poll", ended.download_url)));

  if (download.status !== 200) throw new Unfinished(`the download answered ${download.status}`);
  const { results, unreadable } = complianceResultsOf(download.text);

  if (unreadable > 0) {
    throw new Unfinished(`the download held ${unreadable} lines that are not results`);
  }
  return results.map((result) => keptOf(result));
}

async function jobRead(token: string, ids: ReadonlyArray<string>): Promise<JobRead> {
  const wire = wireOf(token);
  let created = false;

  try {
    const answer = await wire.send("create", createJobCall(complianceJobName("probe-s7")));
    const job = jobOf("create", answer.status, answer.text);

    created = true;
    const uploadPath = ownPath("create", job.upload_url);
    let finished = false;
    const results = await withCleanup(
      { event: "x-api-probe-job-not-cancelled", fields: {} },
      async () => {
        const read = await resultsOf(wire, job.id, ids, uploadPath);

        finished = true;
        return read;
      },
      async () => {
        if (!finished) await wire.send("cancel", cancelJobCall(job.id));
      },
    );

    return {
      finished: true,
      created,
      why: `complete after ${Math.round(wire.waitedMs() / 1000)} s`,
      calls: wire.calls,
      results,
    };
  } catch (error) {
    if (!(error instanceof Unfinished)) throw error;
    return { finished: false, created, why: error.message, calls: wire.calls, results: [] };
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
    reading: {
      kind: "counted",
      counts: { ...NO_COUNTS, complianceJobs: read.created ? 1 : 0 },
      postIds: [],
      problems: [],
    },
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
