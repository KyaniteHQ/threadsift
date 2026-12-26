import type { ZodType } from "zod";

import { DATABASE_HEADER } from "../../../src/core/contract/access-contract.ts";
import { within } from "../../../src/core/contract/deadline.ts";
import { dropEarly, keepEarly, takeEarly } from "./early-reads.ts";
import { hearInstanceTime } from "./instance-clock.ts";
import { showOtherVersion } from "./version-message.ts";

let unauthorized: (() => void) | null = null;

export function setUnauthorizedListener(listener: (() => void) | null): void {
  unauthorized = listener;
}

export function signedOut(): void {
  unauthorized?.();
}

type WriteMethod = "POST" | "PUT" | "PATCH" | "DELETE";

export const NO_DEADLINE = "none";

type Deadline = number | typeof NO_DEADLINE;

interface Write {
  readonly method: WriteMethod;
  readonly deadline: Deadline;
}

export type Method = "GET" | Write;

type JsonValue = string | number | boolean | null | ReadonlyArray<JsonValue> | JsonBody;

export type JsonBody = { readonly [key: string]: JsonValue | undefined };

interface Call {
  readonly json?: JsonBody;
  readonly bytes?: Readonly<Blob>;
  readonly signsOut?: boolean;
  readonly keepalive?: boolean;
  readonly signal?: AbortSignal | undefined;
  readonly database?: string;
}

export interface OkCall extends Call {
  readonly tolerates?: ReadonlyArray<number>;
}

export const READ_DEADLINE_MS = 20_000;

const JSON_HEADERS = { "content-type": "application/json" } as const;

const BYTES_HEADERS = { "content-type": "application/octet-stream" } as const;

export function post(deadline: Deadline): Write {
  return { method: "POST", deadline };
}

export function put(deadline: Deadline): Write {
  return { method: "PUT", deadline };
}

export function patch(deadline: Deadline): Write {
  return { method: "PATCH", deadline };
}

export function del(deadline: Deadline): Write {
  return { method: "DELETE", deadline };
}

function methodOf(method: Method): string {
  return method === "GET" ? method : method.method;
}

function deadlineOf(method: Method): AbortSignal | undefined {
  if (method === "GET") return AbortSignal.timeout(READ_DEADLINE_MS);

  return method.deadline === NO_DEADLINE ? undefined : AbortSignal.timeout(method.deadline);
}

function signalOf(method: Method, caller: AbortSignal | undefined): AbortSignal | undefined {
  const deadline = deadlineOf(method);

  return deadline === undefined ? caller : within(caller, deadline);
}

function bodyInit(json: JsonBody | undefined, bytes: Readonly<Blob> | undefined) {
  if (json !== undefined) return { headers: JSON_HEADERS, body: JSON.stringify(json) };

  return bytes === undefined ? { headers: {} } : { headers: BYTES_HEADERS, body: bytes };
}

function requestInit(
  verb: string,
  { json, bytes, database }: Readonly<Pick<Call, "json" | "bytes" | "database">>,
): RequestInit {
  const { headers, ...body } = bodyInit(json, bytes);

  return {
    method: verb,
    headers: database === undefined ? headers : { ...headers, [DATABASE_HEADER]: database },
    ...body,
  };
}

export function askEarly(database: string, path: string): void {
  keepEarly(database, path, (signal) => asked("GET", path, { signsOut: false, signal, database }));
}

export async function call(
  method: Method,
  path: string,
  options: Readonly<Call> = {},
): Promise<Response> {
  if (method !== "GET") dropEarly(() => true);

  const early = method === "GET" ? takeEarly(path, options.signal) : null;
  const answer = early === null ? null : await early;

  return answer ?? asked(method, path, options);
}

async function asked(
  method: Method,
  path: string,
  { signsOut = true, keepalive = false, signal, ...request }: Readonly<Call>,
): Promise<Response> {
  const verb = methodOf(method);

  const init = { ...requestInit(verb, request), keepalive };

  const limit = signalOf(method, signal);
  const response = await fetch(path, limit === undefined ? init : { ...init, signal: limit });

  hearInstanceTime(response.headers);

  if (signsOut && response.status === 401) signedOut();

  return response;
}

export function unexpected(method: Method, path: string, status: number): Error {
  return new Error(`${methodOf(method)} ${path} answered ${status}`);
}

export async function callOk(
  method: Method,
  path: string,
  options: Readonly<OkCall> = {},
): Promise<Response> {
  const { tolerates = [] } = options;
  const response = await call(method, path, options);

  if (!response.ok && !tolerates.includes(response.status)) {
    throw unexpected(method, path, response.status);
  }

  return response;
}

export async function parsedBody<Parsed>(
  response: Response,
  schema: ZodType<Parsed>,
): Promise<Parsed> {
  const body = schema.safeParse(await response.json());

  if (body.success) return body.data;

  showOtherVersion();
  throw body.error;
}

export async function parsedFrom<Parsed>(
  method: Method,
  path: string,
  schema: ZodType<Parsed>,
  options: Readonly<Call> = {},
): Promise<Parsed> {
  return parsedBody(await callOk(method, path, options), schema);
}

export async function resultFrom<Result>(
  method: Method,
  path: string,
  schema: ZodType<{ result: Result }>,
): Promise<Result> {
  return (await parsedFrom(method, path, schema)).result;
}

export async function parsedOrNull<Parsed>(
  method: Method,
  path: string,
  schema: ZodType<Parsed>,
  absentStatus: number,
  options: Readonly<Call> = {},
): Promise<Parsed | null> {
  const response = await callOk(method, path, { ...options, tolerates: [absentStatus] });

  return response.status === absentStatus ? null : parsedBody(response, schema);
}

export async function parsedOrGone<Parsed, Picked>(
  path: string,
  schema: ZodType<Parsed>,
  pick: (parsed: Readonly<Parsed>) => Picked,
  signal?: AbortSignal,
): Promise<Picked | "gone"> {
  const found = await parsedOrNull("GET", path, schema, 404, { signal });

  return found === null ? "gone" : pick(found);
}

export function withCursor(path: string, cursor: string | null): string {
  return cursor === null ? path : `${path}?cursor=${encodeURIComponent(cursor)}`;
}
