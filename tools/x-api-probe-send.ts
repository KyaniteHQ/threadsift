import { request as httpsRequest } from "node:https";

import { errnoCodeOf, errorClassOf } from "../src/core/kernel/failure-log.ts";
import type { PlannedRequest } from "./x-api-probe-plan.ts";

export const API_ORIGIN = "https://api.x.com";
const REQUEST_DEADLINE_MS = 30_000;
const KEPT_HEADERS = [
  "content-type",
  "date",
  "x-rate-limit-limit",
  "x-rate-limit-remaining",
  "x-rate-limit-reset",
  "x-transaction-id",
  "x-response-time",
] as const;

export type Answer =
  | {
      readonly kind: "answer";
      readonly status: number;
      readonly headers: Readonly<Record<string, string>>;
      readonly text: string;
    }
  | { readonly kind: "no-answer"; readonly errorClass: string };

type Headers = Readonly<Record<string, string | ReadonlyArray<string> | undefined>>;

function keptHeaders(headers: Headers): Readonly<Record<string, string>> {
  return Object.fromEntries(
    KEPT_HEADERS.flatMap((name) => {
      const value = headers[name];

      return value === undefined ? [] : [[name, [value].flat().join(", ")]];
    }),
  );
}

export type Outgoing = {
  readonly method: "GET" | "POST" | "PUT" | "DELETE";
  readonly url: string;
  readonly body?: { readonly type: string; readonly text: string };
};

function headersOf(token: string, body: Outgoing["body"]) {
  const authorization = `Bearer ${token}`;

  if (body === undefined) return { authorization };
  return {
    authorization,
    "content-type": body.type,
    "content-length": Buffer.byteLength(body.text),
  };
}

function answerOf({ method, url, body }: Readonly<Outgoing>, token: string): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const outgoing = httpsRequest(
      url,
      {
        method,
        headers: headersOf(token, body),
        agent: false,
        signal: AbortSignal.timeout(REQUEST_DEADLINE_MS),
      },
      (response) => {
        const chunks: Array<string> = [];

        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          chunks.push(chunk);
        });
        response.on("error", reject);
        response.on("end", () => {
          resolve({
            kind: "answer",
            status: response.statusCode ?? 0,
            headers: keptHeaders(response.headers),
            text: chunks.join(""),
          });
        });
      },
    );

    outgoing.on("error", reject);
    outgoing.end(body?.text);
  });
}

export async function sentWith(outgoing: Readonly<Outgoing>, token: string): Promise<Answer> {
  try {
    return await answerOf(outgoing, token);
  } catch (error) {
    return { kind: "no-answer", errorClass: `${errorClassOf(error)}/${errnoCodeOf(error)}` };
  }
}

export function sentOnce(request: PlannedRequest, token: string): Promise<Answer> {
  const url = new URL(request.path, API_ORIGIN);

  for (const [key, value] of Object.entries(request.query)) url.searchParams.set(key, value);
  return sentWith({ method: "GET", url: url.href }, token);
}
