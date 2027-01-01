import { z } from "zod";

import { InstantSchema } from "./instant.ts";
import { parseJsonText } from "./json-text.ts";
import type { XPostGoneNote } from "./x-read-note.ts";

const COMPLIANCE_JOBS_PATH = "/2/compliance/jobs";

export function complianceJobName(instance: string): string {
  return `threadsift-${instance}`;
}

export const COMPLIANCE_ACTIVE_STATUSES = ["created", "in_progress"] as const;

const JOB_FIELDS =
  "compliance_job.fields=name,created_at,upload_url,upload_expires_at,download_url,download_expires_at";

const POST_ID = /^\d{1,19}$/u;

const ComplianceJobSchema = z.object({
  id: z.string().regex(/^\d{1,32}$/u),
  status: z.string(),
  name: z.string().optional(),
  upload_url: z.string().optional(),
  upload_expires_at: InstantSchema.nullish().catch(null),
  download_url: z.string().optional(),
  download_expires_at: InstantSchema.nullish().catch(null),
});

export type ComplianceJob = z.infer<typeof ComplianceJobSchema>;

export const ComplianceJobAnswerSchema = z.object({ data: ComplianceJobSchema });

export const ComplianceJobListSchema = z.object({ data: z.array(ComplianceJobSchema).optional() });

const ComplianceResultSchema = z.looseObject({
  id: z.string().regex(POST_ID),
  action: z.string().optional(),
  reason: z.string().nullish().catch(null),
  error: z.string().optional(),
});

export type ComplianceResult = z.infer<typeof ComplianceResultSchema>;

const HIDDEN_REASONS: ReadonlySet<string | null | undefined> = new Set(["protected", "suspended"]);

export function goneNoteOfReason(reason: string | null | undefined): XPostGoneNote {
  return HIDDEN_REASONS.has(reason) ? "x-post-hidden" : "x-post-absent";
}

interface ComplianceResults {
  readonly results: ReadonlyArray<ComplianceResult>;
  readonly unreadable: number;
}

function resultOf(line: string): ComplianceResult | null {
  const parsed = parseJsonText(ComplianceResultSchema, line);

  return parsed?.success === true ? parsed.data : null;
}

export function complianceResultsOf(text: string): ComplianceResults {
  const lines = text.split("\n").filter((line) => line.trim() !== "");
  const read = lines.map((line) => resultOf(line));

  return {
    results: read.flatMap((result) =>
      result === null || result.error !== undefined ? [] : [result],
    ),
    unreadable: read.filter((result) => result === null).length,
  };
}

export type ComplianceCall =
  | { readonly method: "GET" | "DELETE"; readonly path: string }
  | {
      readonly method: "POST" | "PUT";
      readonly path: string;
      readonly body: { readonly type: string; readonly text: string };
    };

export function createJobCall(name: string): ComplianceCall {
  return {
    method: "POST",
    path: COMPLIANCE_JOBS_PATH,
    body: {
      type: "application/json",
      text: JSON.stringify({ type: "tweets", name }),
    },
  };
}

export function listJobsCall(): ComplianceCall {
  return { method: "GET", path: `${COMPLIANCE_JOBS_PATH}?type=tweets&${JOB_FIELDS}` };
}

export function readJobCall(id: string): ComplianceCall {
  return { method: "GET", path: `${COMPLIANCE_JOBS_PATH}/${id}?${JOB_FIELDS}` };
}

export function cancelJobCall(id: string): ComplianceCall {
  return { method: "DELETE", path: `${COMPLIANCE_JOBS_PATH}/${id}` };
}

export function uploadCall(path: string, ids: ReadonlyArray<string>): ComplianceCall {
  return { method: "PUT", path, body: { type: "text/plain", text: `${ids.join("\n")}\n` } };
}

export function downloadCall(path: string): ComplianceCall {
  return { method: "GET", path };
}

export function ownPathOf(url: string | undefined, origin: string): string | null {
  if (url === undefined || !URL.canParse(url)) return null;

  const parsed = new URL(url);

  return parsed.origin === origin ? `${parsed.pathname}${parsed.search}` : null;
}
