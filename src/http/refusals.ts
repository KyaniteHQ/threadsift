import type { Context, TypedResponse } from "hono";
import { HTTPException } from "hono/http-exception";
import type { HTTPResponseError } from "hono/types";
import type { JSONParsed } from "hono/utils/types";

import { LIBRARY_CHANGED_CODE } from "../core/contract/access-contract.ts";
import { NOT_FOUND } from "../core/contract/error-wire.ts";
import { RESTORING_REFUSAL } from "../core/contract/restore-contract.ts";
import {
  SEARCH_INDEXING_REFUSAL,
  SEARCH_INDEXING_RETRY_SECONDS,
  SearchIndexing,
} from "../core/contract/search-indexing.ts";
import { logFailure } from "../core/kernel/failure-log.ts";
import type { AdmissionRefusal, Refusal } from "../features/paste/core/paste-refusal.ts";
import { challengeOf } from "./bearer.ts";

export const INTERNAL_ERROR = "Internal error";

const METHOD_NOT_ALLOWED = "Method not allowed";

const LIBRARY_CHANGED_REFUSAL = {
  error:
    "A Restore replaced the library after the caller read it, so the id may name another record now. Read GET /api/session and the record again",
  code: LIBRARY_CHANGED_CODE,
} as const;

export function notFound(c: Context) {
  return c.json({ error: NOT_FOUND }, 404);
}

export function restoring(c: Context) {
  return c.json(RESTORING_REFUSAL, 503);
}

export function libraryChanged(c: Context) {
  return c.json(LIBRARY_CHANGED_REFUSAL, 412);
}

export function notAllowed(c: Context, methods: ReadonlyArray<string>) {
  return c.json({ error: METHOD_NOT_ALLOWED }, 405, { Allow: methods.join(", ") });
}

function logRequestFailure(path: string, cause: unknown): void {
  logFailure("request-failed", { path }, cause);
}

export async function answerFailure(
  error: Readonly<Error | HTTPResponseError>,
  c: Context,
): Promise<Response> {
  if (error instanceof HTTPException) {
    const refusal = error.getResponse();

    if (refusal.headers.get("content-type")?.includes("application/json") === true) {
      return refusal;
    }

    return c.json({ error: (await refusal.text()) || "Request refused" }, error.status);
  }

  if (error instanceof SearchIndexing) {
    return c.json(SEARCH_INDEXING_REFUSAL, 503, {
      "Retry-After": String(SEARCH_INDEXING_RETRY_SECONDS),
    });
  }

  logRequestFailure(c.req.path, error);

  return c.json({ error: INTERNAL_ERROR }, 500);
}

export function failedRequest(path: string, cause: unknown): Response {
  logRequestFailure(path, cause);

  return Response.json({ error: INTERNAL_ERROR }, { status: 500 });
}

type Answer<Status extends Refusal["status"]> = Response &
  TypedResponse<JSONParsed<Extract<Refusal, { readonly status: Status }>["body"]>, Status, "json">;

export function refusing(
  c: Context,
  refusal: Readonly<AdmissionRefusal>,
): Answer<401> | Answer<429> | Answer<503>;
export function refusing(
  c: Context,
  refusal: Readonly<Refusal>,
): Answer<401> | Answer<429> | Answer<503> | Answer<400> | Answer<403> | Answer<409 | 413>;
export function refusing(c: Context, refusal: Readonly<Refusal>) {
  switch (refusal.status) {
    case 401: {
      return c.json(refusal.body, 401, challengeOf("unknown"));
    }

    case 429: {
      c.header("Retry-After", String(refusal.retryAfter));

      return c.json(refusal.body, 429);
    }

    case 503: {
      return c.json(refusal.body, 503);
    }

    case 400: {
      return c.json(refusal.body, 400);
    }

    case 403:
      return c.json(refusal.body, 403);

    case 409:
    case 413: {
      return c.json(refusal.body, refusal.status);
    }

    default: {
      return refusal satisfies never;
    }
  }
}
