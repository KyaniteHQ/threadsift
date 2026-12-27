import { RESET_CODE_MIN } from "../../../src/core/contract/setup-code.ts";
import { readStorage, storeForBrowser, tab, unstore } from "../base/storage-change.ts";

const CODE_KEY = "threadsift.reset-code";
const WRITTEN_KEY = "threadsift.reset-code-written";
const CODE_BYTES = 32;

function read(key: string): string | null {
  return readStorage(() => sessionStorage.getItem(key), null);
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
  storeForBrowser(tab, CODE_KEY, made);

  return made;
}

export function savedResetCode(): string {
  const kept = read(CODE_KEY);

  return kept !== null && kept.length >= RESET_CODE_MIN ? kept : replaceResetCode();
}

export function writtenResetCodeAt(): number | null {
  const kept = Number(read(WRITTEN_KEY));

  return Number.isInteger(kept) && kept > 0 ? kept : null;
}

export function rememberWrittenResetCode(issuedAt: number): void {
  storeForBrowser(tab, WRITTEN_KEY, String(issuedAt));
}

export function forgetResetCodes(): void {
  unstore(tab, CODE_KEY);
  unstore(tab, WRITTEN_KEY);
}
