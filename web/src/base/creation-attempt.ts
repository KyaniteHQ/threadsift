import type { ZodType } from "zod";

import { call, parsedBody, post } from "./calls.ts";
import type { JsonBody } from "./calls.ts";
import { DATABASE_WRITE_DEADLINE_MS } from "./write-deadlines.ts";

export type Creation<Made> =
  | { readonly kind: "created"; readonly made: Made }
  | { readonly kind: "refused" }
  | { readonly kind: "unconfirmed" };

const FIRST_SERVER_FAULT = 500;

export async function attemptCreation<Made>(
  path: string,
  json: JsonBody,
  schema: ZodType<Made>,
): Promise<Creation<Made>> {
  const unconfirmed = { kind: "unconfirmed" } as const;
  let response: Response;

  try {
    response = await call(post(DATABASE_WRITE_DEADLINE_MS), path, { json });
  } catch {
    return unconfirmed;
  }

  if (response.status >= FIRST_SERVER_FAULT) return unconfirmed;

  if (!response.ok) return { kind: "refused" };

  try {
    return { kind: "created", made: await parsedBody(response, schema) };
  } catch {
    return unconfirmed;
  }
}
