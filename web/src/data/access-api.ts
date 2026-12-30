import type { z } from "zod";

import type { RefusalCode } from "../../../src/core/contract/access-contract.ts";
import {
  CreatedTokenResponseSchema,
  OwnerKeyResponseSchema,
  ResetCodeWrittenResponseSchema,
  ResetKeyResponseSchema,
  SessionStateSchema,
  TokenListResponseSchema,
  TokenSummaryResponseSchema,
} from "../../../src/core/contract/access-wire.ts";
import type { Token } from "../../../src/core/contract/access-wire.ts";
import type { Scope } from "../../../src/core/contract/agent-token-contract.ts";
import { ErrorResponseSchema } from "../../../src/core/contract/error-wire.ts";
import { call, callOk, del, parsedFrom, patch, post } from "../base/calls.ts";
import type { JsonBody, Method } from "../base/calls.ts";
import { attemptCreation } from "../base/creation-attempt.ts";
import type { Creation } from "../base/creation-attempt.ts";
import { DATABASE_WRITE_DEADLINE } from "../base/write-deadlines.ts";

export type Session = z.infer<typeof SessionStateSchema>;

type Refusal = { readonly kind: RefusalCode | "failed" };

export type KeyAttempt = { readonly kind: "ok"; readonly ownerKey: string } | Refusal;

type SessionAttempt = { readonly kind: "ok" } | Refusal;

const NO_CONTENT = 204;
const UNAUTHORIZED = 401;
const NOT_FOUND = 404;

async function refusalOf(response: Response): Promise<Refusal> {
  const parsed = ErrorResponseSchema.safeParse(await response.json().catch(() => null));

  return { kind: parsed.success ? (parsed.data.code ?? "failed") : "failed" };
}

interface Asking {
  readonly method?: Method;
  readonly signsOut?: boolean;
  readonly signal?: AbortSignal | undefined;
}

export async function askAccess<Result>(
  path: string,
  json: JsonBody,
  accepted: (response: Response) => Result | Promise<Result>,
  { method = post(DATABASE_WRITE_DEADLINE), signsOut = false, signal }: Asking = {},
): Promise<Result | Refusal> {
  try {
    const response = await call(method, path, { json, signsOut, signal });

    return response.ok ? await accepted(response) : await refusalOf(response);
  } catch {
    return { kind: "failed" };
  }
}

async function issuedKey(response: Response) {
  const { ownerKey } = OwnerKeyResponseSchema.parse(await response.json());

  return { kind: "ok", ownerKey } as const;
}

async function issuedResetKey(response: Response) {
  const body = ResetKeyResponseSchema.parse(await response.json());
  const activateWithinMs = "activateWithinMs" in body ? body.activateWithinMs : null;

  return { kind: "ok", ownerKey: body.ownerKey, activateWithinMs } as const;
}

export function fetchSession(signal: AbortSignal): Promise<Session> {
  return parsedFrom("GET", "/api/session", SessionStateSchema, { signsOut: false, signal });
}

export function setUp(code: string): Promise<KeyAttempt> {
  return askAccess("/api/setup", { code }, issuedKey);
}

export function noContentAnswer(response: Response): SessionAttempt | Promise<Refusal> {
  return response.status === NO_CONTENT ? { kind: "ok" } : refusalOf(response);
}

export function logIn(key: string): Promise<SessionAttempt> {
  return askAccess("/api/login", { key }, noContentAnswer);
}

export function activateOwnerKey(key: string, signal?: AbortSignal): Promise<SessionAttempt> {
  return askAccess("/api/owner-key/activate", { key }, noContentAnswer, { signal });
}

export function changeOwnerKey(currentKey: string): Promise<KeyAttempt> {
  return askAccess("/api/owner-key", { currentKey }, issuedKey, { signsOut: true });
}

function postReset<Result>(accepted: (response: Response) => Promise<Result>) {
  return (code: string, revokeTokens: boolean, signal: AbortSignal) =>
    askAccess("/api/owner-key/reset", { code, revokeTokens }, accepted, { signal });
}

export const resetOwnerKey = postReset(issuedKey);

export const resetWithLogCode = postReset(issuedResetKey);

export type ResetCodeAttempt =
  | ({ readonly kind: "ok" } & z.infer<typeof ResetCodeWrittenResponseSchema>)
  | Refusal;

export function writeResetCode(signal: AbortSignal): Promise<ResetCodeAttempt> {
  return askAccess(
    "/api/owner-key/reset-code",
    {},
    async (response) => ({
      kind: "ok" as const,
      ...ResetCodeWrittenResponseSchema.parse(await response.json()),
    }),
    { signal },
  );
}

export async function logOut(): Promise<void> {
  await callOk(post(DATABASE_WRITE_DEADLINE), "/api/logout", { tolerates: [UNAUTHORIZED] });
}

export async function logOutEveryBrowser(): Promise<"ended" | "expired"> {
  const response = await callOk(post(DATABASE_WRITE_DEADLINE), "/api/logout/all", {
    signsOut: false,
    tolerates: [UNAUTHORIZED],
  });
  return response.status === UNAUTHORIZED ? "expired" : "ended";
}

export async function fetchTokens(signal?: AbortSignal): Promise<Array<Token>> {
  return (await parsedFrom("GET", "/api/tokens", TokenListResponseSchema, { signal })).tokens;
}

type CreatedToken = z.infer<typeof CreatedTokenResponseSchema>;

export function createToken(
  name: string,
  scopes: ReadonlyArray<Scope>,
  dailyBudget: number | null,
): Promise<Creation<CreatedToken>> {
  return attemptCreation("/api/tokens", { name, scopes, dailyBudget }, CreatedTokenResponseSchema);
}

export async function changeBudget(id: number, dailyBudget: number | null): Promise<Token> {
  const { token } = await parsedFrom(
    patch(DATABASE_WRITE_DEADLINE),
    `/api/tokens/${id}`,
    TokenSummaryResponseSchema,
    {
      json: { dailyBudget },
    },
  );

  return token;
}

export async function revokeAllTokens(ids: ReadonlyArray<number>): Promise<"revoked" | "changed"> {
  const response = await callOk(del(DATABASE_WRITE_DEADLINE), "/api/tokens", {
    json: { ids },
    tolerates: [409],
  });
  return response.status === 409 ? "changed" : "revoked";
}

export async function revokeToken(id: number): Promise<void> {
  await callOk(del(DATABASE_WRITE_DEADLINE), `/api/tokens/${id}`, { tolerates: [NOT_FOUND] });
}
