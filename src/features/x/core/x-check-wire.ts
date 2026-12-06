import { z } from "zod";

import type { XCheckFailure } from "../../../core/contract/x-api-contract.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";
import type { XApiAnswer } from "./x-api-answer.ts";
import { type XApiBody, xApiSend } from "./x-api-request.ts";

const JOBS_PATH = "/2/compliance/jobs";

const OK = { from: 200, below: 300 };

const NOT_FOUND = 404;

export interface Wire {
  readonly origin: string;
  readonly token: string;
  readonly signal: AbortSignal;
}

export interface Failed {
  readonly kind: "failed";
  readonly reason: XCheckFailure;
}

const JobSchema = z.object({
  data: z.object({
    id: z.string().regex(/^\d{1,32}$/u),
    status: z.string(),
    upload_url: z.string().optional(),
    download_url: z.string().optional(),
  }),
});

const ResultSchema = z.looseObject({ id: z.string(), action: z.string().optional() });

export type CheckResult = z.infer<typeof ResultSchema>;

type Answered = { readonly kind: "ok"; readonly text: string } | Failed | { readonly kind: "gone" };

interface Request {
  readonly path: string;
  readonly method?: "POST" | "PUT" | "DELETE";
  readonly body?: Readonly<XApiBody>;
}

export function failureOf(answer: Readonly<XApiAnswer>): XCheckFailure {
  if (answer.kind === "refused") return answer.reason;

  return answer.kind === "limited" ? "api-rate-limited" : "api-refused";
}

async function answered(wire: Readonly<Wire>, request: Readonly<Request>): Promise<Answered> {
  const { answer, delivery } = await xApiSend({ ...wire, ...request });

  if (delivery.kind === "answered") {
    if (delivery.status >= OK.from && delivery.status < OK.below)
      return { kind: "ok", text: delivery.text };
    if (delivery.status === NOT_FOUND) return { kind: "gone" };
  }

  return { kind: "failed", reason: failureOf(answer) };
}

function ownPath(url: string | undefined, origin: string): string | null {
  if (url === undefined) return null;

  const parsed = URL.canParse(url) ? new URL(url) : null;

  return parsed?.origin === origin ? `${parsed.pathname}${parsed.search}` : null;
}

export type Created =
  | { readonly kind: "created"; readonly id: string; readonly uploadPath: string }
  | Failed;

export async function createdJob(wire: Readonly<Wire>): Promise<Created> {
  const sent = await answered(wire, {
    path: JOBS_PATH,
    method: "POST",
    body: {
      type: "application/json",
      text: JSON.stringify({ type: "tweets", name: "threadsift-daily-check" }),
    },
  });

  if (sent.kind === "gone") return { kind: "failed", reason: "api-refused" };

  if (sent.kind === "failed") return sent;

  const job = parsedJson(JobSchema, sent.text)?.data;
  const uploadPath = ownPath(job?.upload_url, wire.origin);

  return job === undefined || uploadPath === null
    ? { kind: "failed", reason: "api-answer-refused" }
    : { kind: "created", id: job.id, uploadPath };
}

export async function uploadedIds(
  wire: Readonly<Wire>,
  uploadPath: string,
  ids: readonly string[],
): Promise<Failed | null> {
  const sent = await answered(wire, {
    path: uploadPath,
    method: "PUT",
    body: { type: "text/plain", text: `${ids.join("\n")}\n` },
  });

  if (sent.kind === "ok") return null;

  return sent.kind === "failed" ? sent : { kind: "failed", reason: "upload-refused" };
}

export type Read =
  | { readonly kind: "waiting" }
  | { readonly kind: "complete"; readonly downloadPath: string }
  | { readonly kind: "ended" }
  | Failed;

export async function readJob(wire: Readonly<Wire>, id: string): Promise<Read> {
  const sent = await answered(wire, { path: `${JOBS_PATH}/${id}` });

  if (sent.kind === "gone") return { kind: "ended" };

  if (sent.kind === "failed") return sent;

  const job = parsedJson(JobSchema, sent.text)?.data;

  if (job === undefined) return { kind: "failed", reason: "api-answer-refused" };

  if (job.status === "created" || job.status === "in_progress") return { kind: "waiting" };

  const downloadPath = ownPath(job.download_url, wire.origin);

  return job.status === "complete" && downloadPath !== null
    ? { kind: "complete", downloadPath }
    : { kind: "ended" };
}

export type Downloaded =
  | { readonly kind: "results"; readonly results: readonly CheckResult[] }
  | Failed;

export async function downloadedResults(
  wire: Readonly<Wire>,
  downloadPath: string,
): Promise<Downloaded> {
  const sent = await answered(wire, { path: downloadPath });

  if (sent.kind === "ok")
    return {
      kind: "results",
      results: sent.text.split("\n").flatMap((line) => {
        const result = parsedJson(ResultSchema, line);

        return result === null ? [] : [result];
      }),
    };

  return sent.kind === "failed" ? sent : { kind: "failed", reason: "api-answer-refused" };
}

export async function cancelledJob(wire: Readonly<Wire>, id: string): Promise<void> {
  await answered(wire, { path: `${JOBS_PATH}/${id}`, method: "DELETE" });
}
