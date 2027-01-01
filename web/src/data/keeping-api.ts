import type { z } from "zod";

import {
  HighlightConflictSchema,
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
import type { TextChange } from "../../../src/core/contract/pasted-text-contract.ts";
import { RevisedItemSchema } from "../../../src/core/contract/revised-item.ts";
import { callOk, del, parsedBody, post, put, unexpected } from "../base/calls.ts";
import { RESTORING, callUnlessRestoring, isRestoring } from "../base/unavailable.ts";
import type { Restoring } from "../base/unavailable.ts";
import { DATABASE_WRITE_DEADLINE } from "../base/write-deadlines.ts";

type KeepResult =
  | Readonly<{ kind: "kept" } & z.infer<typeof HighlightResponseSchema>>
  | { readonly kind: "changed" | "refused" | "too-long" }
  | Restoring;

export async function keepHighlight(
  id: number,
  request: Readonly<CreateHighlightRequest>,
  database: string,
): Promise<KeepResult> {
  const method = post(DATABASE_WRITE_DEADLINE);
  const path = `/api/items/${id}/highlights`;
  const response = await callUnlessRestoring(method, path, {
    json: request,
    tolerates: [400, 404, 409, 413],
    database,
  });

  if (isRestoring(response)) return RESTORING;

  if (response.status === 413) return { kind: "too-long" };

  if (response.status === 400) {
    if (SelectorMismatchSchema.safeParse(await response.json().catch(() => null)).success) {
      return { kind: "refused" };
    }
    throw unexpected(method, path, 400);
  }
  if (response.status === 404 || response.status === 409) return { kind: "changed" };

  return { kind: "kept", ...(await parsedBody(response, HighlightResponseSchema)) };
}

export type DropResult =
  | { readonly kind: "removed"; readonly itemRevision: number | null }
  | { readonly kind: "changed"; readonly highlight: Highlight };

export async function dropHighlight(
  id: number,
  highlight: Readonly<Highlight>,
  database: string,
): Promise<DropResult> {
  const response = await callOk(
    del(DATABASE_WRITE_DEADLINE),
    `/api/items/${id}/highlights/${highlight.id}`,
    { json: { noteRevision: highlight.note.revision }, tolerates: [404, 409], database },
  );

  if (response.status === 404) return { kind: "removed", itemRevision: null };

  if (response.status === 409) {
    return { kind: "changed", ...(await parsedBody(response, HighlightConflictSchema)) };
  }

  return { kind: "removed", ...(await parsedBody(response, RevisedItemSchema)) };
}

type TextSaveResult =
  | { readonly kind: "saved" | "changed" | "library-changed" | "failed" }
  | Restoring;

export async function sendPastedText(
  id: number,
  change: TextChange,
  database: string,
): Promise<TextSaveResult> {
  const response = await callUnlessRestoring(
    put(DATABASE_WRITE_DEADLINE),
    `/api/items/${id}/text`,
    { json: change, tolerates: [409, 412], database },
  ).catch(() => null);

  if (response === null) return { kind: "failed" };

  if (isRestoring(response)) return RESTORING;

  if (response.status === 412) return { kind: "library-changed" };

  return { kind: response.status === 409 ? "changed" : "saved" };
}

export type NoteSaveResult =
  | Readonly<{ kind: "saved" } & z.infer<typeof NoteResponseSchema>>
  | { readonly kind: "newer"; readonly note: NoteView }
  | { readonly kind: "library-changed" | "gone" }
  | Restoring;

export async function putNote(
  { item, highlight }: Readonly<{ item: number; highlight?: number | undefined }>,
  request: Readonly<SaveNoteRequest>,
  database: string,
): Promise<NoteSaveResult> {
  const response = await callUnlessRestoring(
    put(DATABASE_WRITE_DEADLINE),
    highlight === undefined
      ? `/api/items/${item}/note`
      : `/api/items/${item}/highlights/${highlight}/note`,
    { json: request, tolerates: highlight === undefined ? [409, 412] : [404, 409, 412], database },
  );

  if (isRestoring(response)) return RESTORING;

  if (response.status === 412) return { kind: "library-changed" };

  if (response.status === 404) return { kind: "gone" };

  return response.status === 409
    ? { kind: "newer", note: (await parsedBody(response, NoteConflictSchema)).note }
    : { kind: "saved", ...(await parsedBody(response, NoteResponseSchema)) };
}
