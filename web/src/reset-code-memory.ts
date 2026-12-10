import { z } from "zod";

import { RESET_CODE_MIN } from "../../src/core/contract/setup-code.ts";
import { changeStorage } from "./storage-change.ts";

const CODE_KEY = "threadsift.reset-code";
const WRITTEN_KEY = "threadsift.reset-code-written";
const CODE_BYTES = 32;

function read(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function keep(key: string, value: string): void {
  changeStorage(() => {
    sessionStorage.setItem(key, value);
  });
}

function drop(key: string): void {
  changeStorage(() => {
    sessionStorage.removeItem(key);
  });
}

function madeCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_BYTES));

  return btoa(String.fromCodePoint(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

export function replaceResetCode(): string {
  const made = madeCode();
  keep(CODE_KEY, made);

  return made;
}

export function savedResetCode(): string {
  const kept = read(CODE_KEY);

  return kept !== null && kept.length >= RESET_CODE_MIN ? kept : replaceResetCode();
}

const WrittenResetCodeSchema = z.object({ issuedAt: z.number().int(), useBy: z.number().int() });

export type WrittenResetCode = Readonly<z.infer<typeof WrittenResetCodeSchema>>;

export function writtenResetCode(now: number): WrittenResetCode | null {
  try {
    const kept = WrittenResetCodeSchema.parse(JSON.parse(read(WRITTEN_KEY) ?? "null"));

    return kept.useBy > now ? kept : null;
  } catch {
    return null;
  }
}

export function rememberWrittenResetCode(written: WrittenResetCode): void {
  keep(WRITTEN_KEY, JSON.stringify(written));
}

export function forgetResetCodes(): void {
  drop(CODE_KEY);
  drop(WRITTEN_KEY);
}
