import {
  LOG_RESET_CODE_BYTES,
  LOG_RESET_CODE_LABEL,
  LOG_RESET_CODE_LIFETIME_MS,
  LOG_RESET_CODE_WINDOW_MS,
} from "../contract/access-contract.ts";
import type { Crypto } from "../contract/crypto.ts";
import { digestOf, randomSecret } from "../contract/encoding.ts";

interface IssuedCode {
  readonly proofDigest: string;
  readonly issuedAt: number;
}

export interface LogResetCodeRequest {
  readonly kind: "written" | "recent";
  readonly issuedAt: number;
}

export interface LogResetCodes {
  readonly request: (now: number) => LogResetCodeRequest;
  readonly admits: (proofDigest: string, now: number) => boolean;
}

export function logResetCodes(crypto: Crypto, announce: (line: string) => void): LogResetCodes {
  let issued: ReadonlyArray<IssuedCode> = [];

  const live = (now: number) =>
    issued.filter(({ issuedAt }) => now - issuedAt < LOG_RESET_CODE_LIFETIME_MS);

  return {
    request: (now) => {
      issued = live(now);

      const newest = issued.at(-1);
      if (newest !== undefined && now - newest.issuedAt < LOG_RESET_CODE_WINDOW_MS) {
        return { kind: "recent", issuedAt: newest.issuedAt };
      }

      const code = randomSecret(crypto, LOG_RESET_CODE_BYTES);
      issued = [...issued, { proofDigest: digestOf(crypto, code), issuedAt: now }];
      announce(`${LOG_RESET_CODE_LABEL} ${code}`);

      return { kind: "written", issuedAt: now };
    },
    admits: (proofDigest, now) =>
      live(now).some((code) =>
        crypto.equal(Uint8Array.fromHex(code.proofDigest), Uint8Array.fromHex(proofDigest)),
      ),
  };
}
