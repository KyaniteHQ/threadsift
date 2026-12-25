import type { XCheckFailure } from "../../../core/contract/x-api-contract.ts";
import {
  COMPLIANCE_ACTIVE_STATUSES,
  ComplianceJobAnswerSchema,
  ComplianceJobListSchema,
  cancelJobCall,
  complianceResultsOf,
  createJobCall,
  downloadCall,
  listJobsCall,
  ownPathOf,
  readJobCall,
  uploadCall,
} from "../../../core/contract/x-compliance-contract.ts";
import type {
  ComplianceCall,
  ComplianceJob,
  ComplianceResult,
} from "../../../core/contract/x-compliance-contract.ts";
import type { SendRequest } from "../../../core/kernel/network.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";
import { refusalOf } from "./x-api-answer.ts";
import { xApiSend } from "./x-api-request.ts";
import type { XApiRequest, XApiSent } from "./x-api-request.ts";

const OK = { from: 200, below: 300 };

const NOT_FOUND = 404;

const CONFLICT = 409;

const BYTE_PATH_REFUSED = new Set([401, 403]);

const RESULT_BYTES = 32 * 1024 * 1024;

export interface Wire {
  readonly request: SendRequest;
  readonly origin: string;
  readonly token: string;
  readonly signal: AbortSignal;
  readonly held: () => Promise<void>;
}

export async function sentOver(
  wire: Readonly<Wire>,
  call: Readonly<XApiRequest & { readonly maxBytes?: number }>,
): Promise<XApiSent> {
  const { held, ...target } = wire;

  await held();

  return xApiSend({ ...target, ...call });
}

export interface Failed {
  readonly kind: "failed";
  readonly reason: XCheckFailure;
}

type Answered =
  | { readonly kind: "ok"; readonly text: string }
  | { readonly kind: "gone" }
  | { readonly kind: "conflict" }
  | { readonly kind: "refused-token" }
  | Failed;

async function answered(
  wire: Readonly<Wire>,
  call: Readonly<ComplianceCall>,
  maxBytes?: number,
): Promise<Answered> {
  const { answer, delivery } = await sentOver(
    wire,
    maxBytes === undefined ? call : { ...call, maxBytes },
  );

  if (delivery.kind === "answered") {
    const { status, text } = delivery;

    if (status >= OK.from && status < OK.below) return { kind: "ok", text };
    if (status === NOT_FOUND) return { kind: "gone" };
    if (status === CONFLICT) return { kind: "conflict" };
    if (BYTE_PATH_REFUSED.has(status)) return { kind: "refused-token" };
  }

  return { kind: "failed", reason: refusalOf(answer) };
}

function asFailure(sent: Answered): Failed {
  return sent.kind === "failed" ? sent : { kind: "failed", reason: "api-refused" };
}

export interface Opened {
  readonly job: ComplianceJob;
  readonly uploadPath: string | null;
}

export type Created =
  | { readonly kind: "created"; readonly opened: Opened }
  | { readonly kind: "conflict" }
  | Failed;

export function openedOf(wire: Readonly<Wire>, job: Readonly<ComplianceJob>): Opened {
  return { job, uploadPath: ownPathOf(job.upload_url, wire.origin) };
}

export async function createdJob(wire: Readonly<Wire>, name: string): Promise<Created> {
  const sent = await answered(wire, createJobCall(name));

  if (sent.kind === "conflict") return sent;

  if (sent.kind !== "ok") return asFailure(sent);

  const job = parsedJson(ComplianceJobAnswerSchema, sent.text)?.data;

  return job === undefined
    ? { kind: "failed", reason: "api-answer-refused" }
    : { kind: "created", opened: openedOf(wire, job) };
}

export type Listed = { readonly kind: "ours"; readonly job: ComplianceJob | null } | Failed;

export async function activeOwnJob(wire: Readonly<Wire>, name: string): Promise<Listed> {
  const sent = await answered(wire, listJobsCall());

  if (sent.kind !== "ok") return asFailure(sent);

  const parsed = parsedJson(ComplianceJobListSchema, sent.text);

  if (parsed === null) return { kind: "failed", reason: "api-answer-refused" };

  const active: ReadonlyArray<string> = COMPLIANCE_ACTIVE_STATUSES;
  const own = (parsed.data ?? []).filter((job) => job.name === name && active.includes(job.status));

  return { kind: "ours", job: own.length === 1 ? (own[0] ?? null) : null };
}

type Uploaded = null | { readonly kind: "expired" } | Failed;

export async function uploadedIds(
  wire: Readonly<Wire>,
  uploadPath: string,
  ids: ReadonlyArray<string>,
): Promise<Uploaded> {
  const sent = await answered(wire, uploadCall(uploadPath, ids));

  if (sent.kind === "ok") return null;

  if (sent.kind === "refused-token") return { kind: "expired" };

  return sent.kind === "failed" ? sent : { kind: "failed", reason: "upload-refused" };
}

export type Read =
  | { readonly kind: "job"; readonly opened: Opened }
  | { readonly kind: "gone" }
  | Failed;

export async function readJob(wire: Readonly<Wire>, id: string): Promise<Read> {
  const sent = await answered(wire, readJobCall(id));

  if (sent.kind === "gone") return sent;

  if (sent.kind !== "ok") return asFailure(sent);

  const job = parsedJson(ComplianceJobAnswerSchema, sent.text)?.data;

  return job === undefined
    ? { kind: "failed", reason: "api-answer-refused" }
    : { kind: "job", opened: openedOf(wire, job) };
}

export type Downloaded =
  | { readonly kind: "results"; readonly results: ReadonlyArray<ComplianceResult> }
  | { readonly kind: "expired" }
  | { readonly kind: "unreadable" }
  | Failed;

export async function downloadedResults(
  wire: Readonly<Wire>,
  downloadPath: string,
): Promise<Downloaded> {
  const sent = await answered(wire, downloadCall(downloadPath), RESULT_BYTES);

  if (sent.kind === "refused-token") return { kind: "expired" };

  if (sent.kind !== "ok") {
    return sent.kind === "failed" ? sent : { kind: "failed", reason: "download-failed" };
  }

  const { results, unreadable } = complianceResultsOf(sent.text);

  return unreadable > 0 ? { kind: "unreadable" } : { kind: "results", results };
}

export async function cancelledJob(wire: Readonly<Wire>, id: string): Promise<Failed | null> {
  const sent = await answered(wire, cancelJobCall(id));

  return sent.kind === "ok" || sent.kind === "gone" ? null : asFailure(sent);
}
