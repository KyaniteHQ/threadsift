import {
  HighlightResponseSchema,
  SelectorMismatchSchema,
} from "../../../src/core/contract/highlight-contract.ts";
import type {
  CreateHighlightRequest,
  Highlight,
} from "../../../src/core/contract/highlight-contract.ts";
import {
  NoteConflictSchema,
  NoteResponseSchema,
} from "../../../src/core/contract/note-contract.ts";
import type { NoteView, SaveNoteRequest } from "../../../src/core/contract/note-contract.ts";
import { RevisedItemSchema } from "../../../src/core/contract/revised-item.ts";
import { callOk, del, parsedBody, post, put, unexpected } from "../base/calls.ts";
import { RESTORING, callUnlessRestoring, isRestoring } from "../base/unavailable.ts";
import type { Restoring } from "../base/unavailable.ts";
import { DATABASE_WRITE_DEADLINE_MS } from "../base/write-deadlines.ts";

type KeepResult =
  | { readonly kind: "kept"; readonly highlight: Highlight; readonly itemRevision: number }
  | { readonly kind: "changed" }
  | { readonly kind: "refused" }
  | Restoring;

export async function keepHighlight(
  id: number,
  request: Readonly<CreateHighlightRequest>,
  database: string,
): Promise<KeepResult> {
  const method = post(DATABASE_WRITE_DEADLINE_MS);
  const path = `/api/items/${id}/highlights`;
  const response = await callUnlessRestoring(method, path, {
    json: request,
    tolerates: [400, 404, 409],
    database,
  });

  if (isRestoring(response)) return RESTORING;

  if (response.status === 400) {
    if (SelectorMismatchSchema.safeParse(await response.json().catch(() => null)).success) {
      return { kind: "refused" };
    }
    throw unexpected(method, path, 400);
  }
  if (response.status === 404 || response.status === 409) return { kind: "changed" };

  return { kind: "kept", ...(await parsedBody(response, HighlightResponseSchema)) };
}

export async function dropHighlight(
  id: number,
  highlightId: number,
  database: string,
): Promise<number | null> {
  const response = await callOk(
    del(DATABASE_WRITE_DEADLINE_MS),
    `/api/items/${id}/highlights/${highlightId}`,
    { tolerates: [404], database },
  );

  return response.status === 404
    ? null
    : (await parsedBody(response, RevisedItemSchema)).itemRevision;
}

export type NoteSaveResult =
  | { readonly kind: "saved"; readonly note: NoteView; readonly itemRevision: number }
  | { readonly kind: "newer"; readonly note: NoteView }
  | { readonly kind: "library-changed" }
  | Restoring;

export async function putNote(
  id: number,
  request: Readonly<SaveNoteRequest>,
  database: string,
): Promise<NoteSaveResult> {
  const response = await callUnlessRestoring(
    put(DATABASE_WRITE_DEADLINE_MS),
    `/api/items/${id}/note`,
    { json: request, tolerates: [409, 412], database },
  );

  if (isRestoring(response)) return RESTORING;

  if (response.status === 412) return { kind: "library-changed" };

  return response.status === 409
    ? { kind: "newer", note: (await parsedBody(response, NoteConflictSchema)).note }
    : { kind: "saved", ...(await parsedBody(response, NoteResponseSchema)) };
}
