import {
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
}

export type LogCodeRequest =
  | { readonly kind: "written"; readonly issuedAt: number; readonly nextAt: number }
  | { readonly kind: "recent"; readonly nextAt: number };

export interface LogRecovery {
  readonly request: (now: number) => LogCodeRequest;
  readonly admits: (proofDigest: string, now: number) => boolean;
  readonly live: (now: number) => ReadonlyArray<IssuedLogCode>;
}

export function logRecovery(crypto: Crypto, announce: (line: string) => void): LogRecovery {
  let issued: ReadonlyArray<IssuedLogCode> = [];

  const live = (now: number) =>
    issued.filter(({ issuedAt }) => now - issuedAt < LOG_RESET_CODE_LIFETIME_MS);

  return {
    live,
    request: (now) => {
      issued = live(now);

      const newest = issued.at(-1);
      if (newest !== undefined && now - newest.issuedAt < LOG_RESET_CODE_WINDOW_MS) {
        return { kind: "recent", nextAt: newest.issuedAt + LOG_RESET_CODE_WINDOW_MS };
      }

      const code = randomSecret(crypto, LOG_RESET_CODE_BYTES);
      issued = [...issued, { proofDigest: digestOf(crypto, code), issuedAt: now }];
      announce(`${LOG_RESET_CODE_LABEL} ${code} written ${logResetStamp(now)}`);

      return { kind: "written", issuedAt: now, nextAt: now + LOG_RESET_CODE_WINDOW_MS };
    },
    admits: (proofDigest, now) =>
      live(now).some((code) =>
        crypto.equal(Uint8Array.fromHex(code.proofDigest), Uint8Array.fromHex(proofDigest)),
      ),
  };
}
