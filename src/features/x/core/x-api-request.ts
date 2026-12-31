import { z } from "zod";

import { THREAD_CONTENT_BYTES } from "../../../core/contract/limits.ts";
import { REQUEST_DEADLINE_MS } from "../../../core/contract/request-waits.ts";
import { readCapped } from "../../../core/kernel/capped.ts";
import type { Capped } from "../../../core/kernel/capped.ts";
import { errnoCodeOf, reportFailure } from "../../../core/kernel/failure-log.ts";
import { REQUEST_HEADERS } from "../../../core/kernel/network.ts";
import type { SendRequest } from "../../../core/kernel/network.ts";
import { answerOf } from "./x-api-answer.ts";
import type { XApiAnswer } from "./x-api-answer.ts";
const EMPTY: Capped = { bytes: new Uint8Array(), cut: false };

const NOT_CONNECTED = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"]);

const CausedSchema = z.looseObject({ cause: z.unknown() });

interface XApiBody {
  readonly type: string;
  readonly text: string;
}

export type XApiRequest =
  | { readonly path: string; readonly method?: "GET" | "DELETE"; readonly body?: undefined }
  | { readonly path: string; readonly method: "POST" | "PUT"; readonly body: XApiBody };

export interface XApiTarget {
  readonly request: SendRequest;
  readonly origin: string;
  readonly token: string;
  readonly signal: AbortSignal | null;
}

export type XApiCall = XApiRequest & XApiTarget & { readonly maxBytes?: number };

export type Delivery =
  | { readonly kind: "not-sent" }
  | { readonly kind: "unknown" }
  | { readonly kind: "answered"; readonly status: number; readonly text: string };

export interface XApiSent {
  readonly answer: XApiAnswer;
  readonly delivery: Delivery;
}

export const UNREACHABLE: XApiAnswer = { kind: "refused", reason: "api-unreachable", status: null };

function headersOf(token: string, body: Readonly<XApiBody> | undefined): Headers {
  const headers = new Headers({
    ...REQUEST_HEADERS,
    accept: "application/json",
    authorization: `Bearer ${token}`,
  });

  if (body !== undefined) headers.set("content-type", body.type);
  return headers;
}

async function sent(call: Readonly<XApiCall>): Promise<Response | "not-sent" | "unknown"> {
  const { request, origin, token, path, signal } = call;

  if (signal?.aborted === true) return "not-sent";

  try {
    return await request(`${origin}${path}`, {
      method: call.method ?? "GET",
      headers: headersOf(token, call.body),
      body: call.body?.text ?? null,
      signal: AbortSignal.any([
        ...(signal === null ? [] : [signal]),
        AbortSignal.timeout(REQUEST_DEADLINE_MS),
      ]),
    });
  } catch (cause) {
    reportFailure({ event: "x-api-request-failed", fields: {} }, cause);
    const caused = CausedSchema.safeParse(cause);
    const codes = [cause, caused.success ? caused.data.cause : null].map((failure) =>
      errnoCodeOf(failure),
    );

    return codes.some((code) => NOT_CONNECTED.has(code)) ? "not-sent" : "unknown";
  }
}

export async function xApiSend(call: Readonly<XApiCall>): Promise<XApiSent> {
  const response = await sent(call);

  if (response === "not-sent" || response === "unknown") {
    return { answer: UNREACHABLE, delivery: { kind: response } };
  }

  const { status } = response;

  try {
    const { bytes, cut } =
      response.body === null
        ? EMPTY
        : await readCapped(response.body, call.maxBytes ?? THREAD_CONTENT_BYTES);
    const text = new TextDecoder().decode(bytes);

    if (cut) {
      return {
        answer: { kind: "refused", reason: "api-answer-refused", status },
        delivery: { kind: "unknown" },
      };
    }

    return {
      answer: answerOf({ status, header: (name) => response.headers.get(name), text }, Date.now()),
      delivery: { kind: "answered", status, text },
    };
  } catch (cause) {
    reportFailure({ event: "x-api-answer-unread", fields: { status } }, cause);

    return { answer: UNREACHABLE, delivery: { kind: "unknown" } };
  }
}
