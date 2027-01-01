import { z } from "zod";

import { escapedJson } from "../contract/format.ts";
import type { JsonField } from "../contract/format.ts";

const SQLITE_CONSTANTS = new Set([
  "SQLITE_BUSY",
  "SQLITE_CORRUPT",
  "SQLITE_CONSTRAINT",
  "SQLITE_CONSTRAINT_CHECK",
  "SQLITE_CONSTRAINT_FOREIGNKEY",
  "SQLITE_CONSTRAINT_NOTNULL",
  "SQLITE_CONSTRAINT_PRIMARYKEY",
  "SQLITE_CONSTRAINT_TRIGGER",
  "SQLITE_CONSTRAINT_UNIQUE",
  "SQLITE_ERROR",
  "SQLITE_FULL",
  "SQLITE_IOERR",
  "SQLITE_LOCKED",
  "SQLITE_READONLY",
  "SQLITE_TOOBIG",
]);

const SQLITE_CONSTANT = /SQLITE_[A-Z_]+/gu;

const DatabaseErrorSchema = z.looseObject({
  message: z.string().optional(),
  errcode: z.int().min(1).max(0xff_ff).optional(),
  cause: z.unknown().optional(),
});

const LogTextSchema = z.string().brand<"LogText">();

type LogText = z.output<typeof LogTextSchema>;

const LOG_TEXT_MAX = 1000;

const ADDRESS = /(?<![a-z\d+.-])[a-z\d+.-]+:\/\/\S+/giu;

const QUERY = /\?\S+/gu;

export function loggable(text: string): LogText {
  return LogTextSchema.parse(
    text.replaceAll(ADDRESS, "(address)").replaceAll(QUERY, "").slice(0, LOG_TEXT_MAX),
  );
}

type Loggable<Field> =
  Field extends ReadonlyArray<infer Element>
    ? ReadonlyArray<Loggable<Element>>
    : string extends Field
      ? LogText
      : Field;

type LogFields<Given> = Given & {
  readonly [Name in keyof Given]: Loggable<Given[Name]>;
};

export function errorClassOf(cause: unknown): LogText {
  return loggable(cause instanceof Error ? cause.constructor.name : "NotAnError");
}

const ErrnoSchema = z.looseObject({ code: z.string().regex(/^E[A-Z0-9]+$/u) });

export function errnoCodeOf(cause: unknown): LogText {
  const errno = ErrnoSchema.safeParse(cause);

  return loggable(errno.success ? errno.data.code : "none");
}

export function databaseCodeOf(cause: unknown): LogText {
  return loggable(databaseCodeWithin(cause, 0));
}

function databaseCodeWithin(cause: unknown, depth: number): string {
  const failure = DatabaseErrorSchema.safeParse(cause);

  if (!failure.success) return "unknown";

  if (failure.data.errcode !== undefined) return String(failure.data.errcode);

  const [constant] = (failure.data.message?.match(SQLITE_CONSTANT) ?? [])
    .filter((name) => SQLITE_CONSTANTS.has(name))
    .toSorted((first, second) => second.length - first.length);

  if (constant !== undefined) return constant;

  return depth < 2 ? databaseCodeWithin(failure.data.cause, depth + 1) : "unknown";
}

type Fields = Readonly<Record<string, JsonField>>;

export function report<const Given extends Fields>(event: string, fields: LogFields<Given>): void {
  console.warn(escapedJson({ event, ...fields }));
}

function writeFailure(event: string, fields: Fields, cause: unknown): void {
  console.error(escapedJson({ event, ...fields, error: errorClassOf(cause) }));
}

export function logFailure<const Given extends Fields>(
  event: string,
  fields: LogFields<Given>,
  cause: unknown,
): void {
  reportFailure({ event, fields }, cause);
}

interface FailureLine<Given extends Fields> {
  readonly event: string;
  readonly fields: LogFields<Given>;
}

const ABSENT_CODES = new Map([
  ["databaseCode", "unknown"],
  ["errno", "none"],
]);

function codesOf(cause: unknown): Readonly<Record<string, LogText>> {
  const found = { databaseCode: databaseCodeOf(cause), errno: errnoCodeOf(cause) };

  return Object.fromEntries(
    Object.entries(found).filter(([name, code]) => code !== ABSENT_CODES.get(name)),
  );
}

export function reportFailure<const Given extends Fields>(
  failure: Readonly<FailureLine<Given>>,
  cause: unknown,
): void {
  try {
    writeFailure(failure.event, { ...failure.fields, ...codesOf(cause) }, cause);
  } catch (error) {
    console.error(
      escapedJson({ event: "failure-unreadable", failed: failure.event, thrown: typeof error }),
    );
  }
}

export async function readOrAssume<Answer, const Given extends Fields>(
  assumed: Answer,
  failure: Readonly<FailureLine<Given>>,
  read: () => Promise<Answer>,
): Promise<Answer> {
  try {
    return await read();
  } catch (cause) {
    reportFailure(failure, cause);

    return assumed;
  }
}

export async function bestEffort<Done, const Given extends Fields>(
  failure: Readonly<FailureLine<Given>>,
  cleanup: () => Promise<Done>,
): Promise<void> {
  await readOrAssume(undefined, failure, async () => {
    await cleanup();
  });
}

export async function withCleanup<Result, Done, const Given extends Fields>(
  failure: Readonly<FailureLine<Given>>,
  body: () => Promise<Result>,
  cleanup: () => Promise<Done>,
): Promise<Result> {
  let result: Result;

  try {
    result = await body();
  } catch (error) {
    await bestEffort(failure, cleanup);

    throw error;
  }

  await cleanup();

  return result;
}
