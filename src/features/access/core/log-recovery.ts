import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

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
import { DATABASE_NOW } from "../../../core/kernel/sql-expressions.ts";

export interface LiveLogCode {
  readonly proofDigest: string;
  readonly issuedAt: number;
  readonly leftMs: number;
}

export type LogCodeRequest =
  | {
      readonly kind: "written";
      readonly issuedAt: number;
      readonly nextAt: number;
      readonly leftMs: number;
    }
  | { readonly kind: "recent"; readonly nextAt: number };

export interface LogRecovery {
  readonly request: () => LogCodeRequest;
  readonly live: () => ReadonlyArray<LiveLogCode>;
  readonly admits: (proofDigest: string) => boolean;
  readonly openActivation: (keyDigest: string) => number;
  readonly activationGuard: (keyDigest: string) => SQL | "expired" | null;
  readonly closeActivation: () => void;
}

interface Ending {
  readonly until: number;
}

type WrittenCode = Ending & Pick<LiveLogCode, "proofDigest" | "issuedAt">;

const leftMs = ({ until }: Ending) => Math.max(0, Math.ceil(until - performance.now()));

function activationRecord(): Pick<
  LogRecovery,
  "openActivation" | "activationGuard" | "closeActivation"
> {
  let pending: (Ending & { readonly keyDigest: string }) | null = null;

  return {
    openActivation: (keyDigest) => {
      pending = { keyDigest, until: performance.now() + LOG_RESET_ACTIVATION_WINDOW_MS };
      return LOG_RESET_ACTIVATION_WINDOW_MS;
    },
    activationGuard: (keyDigest) => {
      if (pending?.keyDigest !== keyDigest) return null;

      const left = leftMs(pending);
      return left > 0 ? sql`${DATABASE_NOW} < ${Date.now() + left}` : "expired";
    },
    closeActivation: () => {
      pending = null;
    },
  };
}

export function logRecovery(crypto: Crypto, announce: (line: string) => void): LogRecovery {
  let codes: ReadonlyArray<WrittenCode> = [];

  const live = () =>
    codes
      .map((code) => ({
        proofDigest: code.proofDigest,
        issuedAt: code.issuedAt,
        leftMs: leftMs(code),
      }))
      .filter((code) => code.leftMs > 0);

  return {
    ...activationRecord(),
    live,
    admits: (proofDigest) =>
      live().some((code) =>
        crypto.equal(Uint8Array.fromHex(code.proofDigest), Uint8Array.fromHex(proofDigest)),
      ),
    request: () => {
      codes = codes.filter((code) => leftMs(code) > 0);

      const newest = codes.at(-1);
      if (
        newest !== undefined &&
        LOG_RESET_CODE_LIFETIME_MS - leftMs(newest) < LOG_RESET_CODE_WINDOW_MS
      ) {
        return { kind: "recent", nextAt: newest.issuedAt + LOG_RESET_CODE_WINDOW_MS };
      }

      const code = randomSecret(crypto, LOG_RESET_CODE_BYTES);
      const issuedAt = Date.now();
      const until = performance.now() + LOG_RESET_CODE_LIFETIME_MS;
      codes = [...codes, { proofDigest: digestOf(crypto, code), issuedAt, until }];
      announce(`${LOG_RESET_CODE_LABEL} ${code} written ${logResetStamp(issuedAt)}`);

      return {
        kind: "written",
        issuedAt,
        nextAt: issuedAt + LOG_RESET_CODE_WINDOW_MS,
        leftMs: LOG_RESET_CODE_LIFETIME_MS,
      };
    },
  };
}
