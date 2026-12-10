import { LOG_RESET_CODE_LIFETIME_MS } from "../../src/core/contract/access-contract.ts";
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

export function writtenResetCodeAt(now: number): number | null {
  const kept = Number(read(WRITTEN_KEY));

  return Number.isInteger(kept) && now - kept < LOG_RESET_CODE_LIFETIME_MS ? kept : null;
}

export function rememberWrittenResetCode(issuedAt: number): void {
  keep(WRITTEN_KEY, String(issuedAt));
}

export function forgetResetCodes(): void {
  drop(CODE_KEY);
  drop(WRITTEN_KEY);
}
