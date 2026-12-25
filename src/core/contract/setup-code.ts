import type { SetupCodeStatus } from "./access-contract.ts";
import type { SyncCrypto } from "./sync-crypto.ts";

export const SETUP_CODE_MIN = 32;

export const RESET_CODE_MIN = 32;

const OPERATOR_CODES = [
  ["SETUP_CODE", SETUP_CODE_MIN],
  ["OWNER_RESET_CODE", RESET_CODE_MIN],
] as const;

type OperatorCodeName = (typeof OPERATOR_CODES)[number][0];

export function shortOperatorCodes(
  variables: Readonly<Partial<Record<OperatorCodeName, string | undefined>>>,
): ReadonlyArray<string> {
  return OPERATOR_CODES.flatMap(([name, minimum]) =>
    checkConfiguredCode(variables[name], minimum).status === "short"
      ? [`${name} must be at least ${minimum} characters`]
      : [],
  );
}

export type SetupCodeProblem = Exclude<SetupCodeStatus, "set">;

type SetupCodeCheck =
  | { readonly status: "set"; readonly code: string }
  | { readonly status: SetupCodeProblem };

export function checkConfiguredCode(code: string | undefined, minimum: number): SetupCodeCheck {
  if (code === undefined) {
    return { status: "missing" };
  }

  return code.length < minimum ? { status: "short" } : { status: "set", code };
}

export function codeProof(crypto: SyncCrypto, typed: string, configured: string): true | null {
  return crypto.equal(crypto.sha256(typed), crypto.sha256(configured)) ? true : null;
}
