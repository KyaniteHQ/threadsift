import {
  LOG_RESET_CODE_BYTES,
  LOG_RESET_CODE_LABEL,
  LOG_RESET_CODE_LIFETIME_MS,
  LOG_RESET_CODE_WINDOW_MS,
} from "../contract/access-contract.ts";
import type { Crypto } from "../contract/crypto.ts";
import { digestMatches, digestOf, randomSecret } from "../contract/encoding.ts";

interface IssuedCode {
  readonly proofDigest: string;
  readonly browserDigest: string;
  readonly issuedAt: number;
}

export type LogResetCodeRequest =
  | { readonly kind: "written"; readonly issuedAt: number; readonly browser: string }
  | { readonly kind: "recent"; readonly issuedAt: number };

export interface LogResetCodes {
  readonly request: (browser: string | undefined, now: number) => LogResetCodeRequest;
  readonly admits: (proofDigest: string, browser: string | undefined, now: number) => boolean;
}

export function logResetCodes(crypto: Crypto, announce: (line: string) => void): LogResetCodes {
  let issued: ReadonlyArray<IssuedCode> = [];

  const live = (now: number) =>
    issued.filter(({ issuedAt }) => now - issuedAt < LOG_RESET_CODE_LIFETIME_MS);

  return {
    request: (browser, now) => {
      issued = live(now);

      const last = issued.at(-1);
      if (last !== undefined && now - last.issuedAt < LOG_RESET_CODE_WINDOW_MS) {
        return { kind: "recent", issuedAt: last.issuedAt };
      }

      const code = randomSecret(crypto, LOG_RESET_CODE_BYTES);
      const bound = browser ?? randomSecret(crypto, LOG_RESET_CODE_BYTES);
      issued = [
        ...issued,
        {
          proofDigest: digestOf(crypto, code),
          browserDigest: digestOf(crypto, bound),
          issuedAt: now,
        },
      ];
      announce(`${LOG_RESET_CODE_LABEL} ${code}`);

      return { kind: "written", issuedAt: now, browser: bound };
    },
    admits: (proofDigest, browser, now) =>
      browser !== undefined &&
      live(now).some(
        (code) =>
          crypto.equal(Uint8Array.fromHex(code.proofDigest), Uint8Array.fromHex(proofDigest)) &&
          digestMatches(crypto, browser, code.browserDigest),
      ),
  };
}
