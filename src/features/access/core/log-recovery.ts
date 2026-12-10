import {
  LOG_RESET_ACTIVATION_WINDOW_MS,
  LOG_RESET_CODE_BYTES,
  LOG_RESET_CODE_LABEL,
  LOG_RESET_CODE_LIFETIME_MS,
  LOG_RESET_CODE_WINDOW_MS,
  logResetStamp,
} from "../../../core/contract/access-contract.ts";
import type { Crypto } from "../../../core/contract/crypto.ts";
import { digestOf, randomSecret } from "../../../core/contract/encoding.ts";

export interface IssuedLogCode {
  readonly proofDigest: string;
  readonly issuedAt: number;
  readonly resetAt: number | null;
}

export type LogCodeRequest =
  | { readonly kind: "written"; readonly issuedAt: number; readonly nextAt: number }
  | { readonly kind: "recent"; readonly nextAt: number };

export interface LogRecovery {
  readonly request: (now: number) => LogCodeRequest;
  readonly reset: (proofDigest: string, now: number) => boolean;
  readonly activationLeftMs: (proofDigest: string, now: number) => number | null;
  readonly live: (now: number) => ReadonlyArray<IssuedLogCode>;
}

export function codeTimeLeftMs(issuedAt: number, now: number): number {
  return Math.max(0, issuedAt + LOG_RESET_CODE_LIFETIME_MS - now);
}

const isLive = ({ issuedAt }: IssuedLogCode, now: number) => codeTimeLeftMs(issuedAt, now) > 0;

export function logRecovery(crypto: Crypto, announce: (line: string) => void): LogRecovery {
  let issued: ReadonlyArray<IssuedLogCode> = [];

  const live = (now: number) => issued.filter((code) => isLive(code, now));
  const holds = ({ proofDigest }: IssuedLogCode, wanted: string) =>
    crypto.equal(Uint8Array.fromHex(proofDigest), Uint8Array.fromHex(wanted));

  return {
    live,
    request: (now) => {
      issued = issued.filter((code) => code.resetAt !== null || isLive(code, now));

      const newest = issued.at(-1);
      if (newest !== undefined && now - newest.issuedAt < LOG_RESET_CODE_WINDOW_MS) {
        return { kind: "recent", nextAt: newest.issuedAt + LOG_RESET_CODE_WINDOW_MS };
      }

      const code = randomSecret(crypto, LOG_RESET_CODE_BYTES);
      issued = [...issued, { proofDigest: digestOf(crypto, code), issuedAt: now, resetAt: null }];
      announce(`${LOG_RESET_CODE_LABEL} ${code} written ${logResetStamp(now)}`);

      return { kind: "written", issuedAt: now, nextAt: now + LOG_RESET_CODE_WINDOW_MS };
    },
    reset: (proofDigest, now) => {
      const used = live(now).find((code) => holds(code, proofDigest));
      if (used === undefined) return false;

      issued = issued.map((code) => (code === used ? { ...code, resetAt: now } : code));
      return true;
    },
    activationLeftMs: (proofDigest, now) => {
      const resetAt = issued.find((code) => holds(code, proofDigest))?.resetAt ?? null;

      return resetAt === null ? null : Math.max(0, resetAt + LOG_RESET_ACTIVATION_WINDOW_MS - now);
    },
  };
}
