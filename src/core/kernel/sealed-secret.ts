import { base64url, fromBase64url } from "../contract/encoding.ts";
import type { SealedCredentialState } from "../contract/sealed-credential.ts";

export const SECRET_KEY_PATTERN = /^[\da-f]{64}$/iu;
const IV_BYTES = 12;

const SEAL_TAG = "v2";

export const SEALED_AS = {
  providerKey: "provider-key",
  grokBotKey: "grok-bot-key",
  githubToken: "github-token",
  vaultToken: "vault-token",
  xApiToken: "x-api-token",
  redditSession: "reddit-session",
  openRouterVerifier: "openrouter-verifier",
} as const;

type SealedAs = (typeof SEALED_AS)[keyof typeof SEALED_AS];

type DestinationSealed = typeof SEALED_AS.providerKey | typeof SEALED_AS.grokBotKey;

type Binding =
  | readonly [purpose: Exclude<SealedAs, DestinationSealed>]
  | readonly [purpose: DestinationSealed, destination: string];

function sealingKey(configured: string | undefined): Promise<CryptoKey | null> {
  if (configured === undefined || !SECRET_KEY_PATTERN.test(configured)) {
    return Promise.resolve(null);
  }

  const bytes = Uint8Array.from(configured.match(/../gu) ?? [], (pair) =>
    Number.parseInt(pair, 16),
  );

  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

function boundTo(binding: Binding): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(["threadsift/sealed", ...binding].join("/"));
}

function partsOf(value: string) {
  const [tag, iv, encrypted, extra] = value.split(".");

  if (tag !== SEAL_TAG || iv === undefined || encrypted === undefined || extra !== undefined) {
    return null;
  }

  return {
    iv: new Uint8Array(fromBase64url(iv)),
    encrypted: new Uint8Array(fromBase64url(encrypted)),
  };
}

export async function sealedSecrets(configured: string | undefined) {
  const key = await sealingKey(configured);

  if (key === null) return null;

  const seal = async (value: string, ...binding: Binding): Promise<string> => {
    const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));

    const encrypted = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: boundTo(binding) },
      key,
      new TextEncoder().encode(value),
    );

    return `${SEAL_TAG}.${base64url(iv)}.${base64url(new Uint8Array(encrypted))}`;
  };

  const open = async (value: string, ...binding: Binding): Promise<string | null> => {
    try {
      const parts = partsOf(value);

      if (parts === null) return null;

      const algorithm = { name: "AES-GCM", iv: parts.iv, additionalData: boundTo(binding) };

      return new TextDecoder().decode(await crypto.subtle.decrypt(algorithm, key, parts.encrypted));
    } catch (error) {
      if (error instanceof DOMException || error instanceof SyntaxError) return null;

      throw error;
    }
  };

  return { seal, open } as const;
}

export type Sealer = NonNullable<Awaited<ReturnType<typeof sealedSecrets>>>;

export function sealedCredentialState(
  sealer: Readonly<Sealer> | null,
  saved: Readonly<{ opened: boolean }> | null,
): SealedCredentialState {
  if (sealer === null) return "no-sealing-key";

  if (saved === null) return "none";

  return saved.opened ? "saved" : "unreadable";
}
