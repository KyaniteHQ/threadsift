import type { RefusalCode } from "../../../core/contract/access-contract.ts";
import { RESET_CODE_MIN, SETUP_CODE_MIN } from "../../../core/contract/setup-code.ts";

interface RefusalText {
  readonly status: number;
  readonly error: string;
}

const REFUSALS = {
  "owner-exists": { status: 409, error: "An owner exists already" },
  "setup-missing": {
    status: 503,
    error: "This Instance has no setup code",
  },
  "setup-short": {
    status: 503,
    error: `The setup code is shorter than ${SETUP_CODE_MIN} characters, so it is not used`,
  },
  "wrong-setup-code": { status: 403, error: "The setup code is wrong" },
  "wrong-owner-key": { status: 403, error: "The owner key is wrong" },
  "wrong-reset-code": { status: 403, error: "The reset code is wrong" },
  "owner-key-changed": {
    status: 409,
    error: "The owner key or session changed while this call ran",
  },
  "reset-missing": { status: 503, error: "This Instance has no reset code" },
  "reset-short": {
    status: 503,
    error: `The reset code is shorter than ${RESET_CODE_MIN} characters, so it is not used`,
  },
  "reset-used": { status: 409, error: "The reset code was used already" },
  "reset-expired": { status: 409, error: "The time to activate the key of this reset ran out" },
  "passkey-elsewhere": { status: 403, error: "Passkeys do not work at this address" },
  "passkey-refused": { status: 403, error: "The passkey answer is wrong, late or used already" },
  "passkey-unknown": { status: 403, error: "This Instance does not have that passkey" },
  "passkey-removed": { status: 404, error: "That passkey was removed from this Instance" },
  "no-owner": { status: 409, error: "This Instance has no owner yet" },
} as const satisfies Readonly<Record<RefusalCode, RefusalText>>;

type RefusalName = keyof typeof REFUSALS;

export interface Refused<Name extends RefusalName> {
  readonly kind: "refused";
  readonly status: (typeof REFUSALS)[Name]["status"];
  readonly body: { readonly error: string; readonly code: Name };
}

export function refused<Name extends RefusalName>(name: Name): Refused<Name> {
  const { status, error } = REFUSALS[name];

  return { kind: "refused", status, body: { error, code: name } };
}
