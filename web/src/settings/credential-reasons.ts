import type { SealedCredentialState } from "../../../src/core/contract/sealed-credential.ts";

interface CredentialWords {
  readonly noSealingKey: string;
  readonly noCredential: string;
  readonly unreadable: string | null;
  readonly removeNothing: string;
}

interface CredentialReasons {
  readonly save: string | null;
  readonly verify: string | null;
  readonly remove: string | null;
}

function verifyReason(
  state: SealedCredentialState,
  words: Readonly<CredentialWords>,
): string | null {
  switch (state) {
    case "no-sealing-key":
      return words.noSealingKey;
    case "none":
      return words.noCredential;
    case "unreadable":
      return words.unreadable;
    case "saved":
      return null;
    default: {
      const exhaustive: never = state;

      return exhaustive;
    }
  }
}

export function credentialReasons(
  state: SealedCredentialState,
  words: Readonly<CredentialWords>,
): CredentialReasons {
  return {
    save: state === "no-sealing-key" ? words.noSealingKey : null,
    verify: verifyReason(state, words),
    remove: state === "none" ? words.removeNothing : null,
  };
}
