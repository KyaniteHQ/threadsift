import { base64url, fromBase64url } from "../contract/encoding.ts";

export const SECRET_KEY_PATTERN = /^[\da-f]{64}$/iu;
const IV_BYTES = 12;

export const SEALED_AS = {
  providerKey: "provider-key",
  grokBotKey: "grok-bot-key",
  githubToken: "github-token",
  vaultToken: "vault-token",
  xApiToken: "x-api-token",
  redditSession: "reddit-session",
  openRouterVerifier: "openrouter-verifier",
} as const;

export type SealedAs = (typeof SEALED_AS)[keyof typeof SEALED_AS];

function sealingKey(configured: string | undefined): Promise<CryptoKey | null> {
  if (configured === undefined || !SECRET_KEY_PATTERN.test(configured)) {
    return Promise.resolve(null);
  }

  const bytes = Uint8Array.from(configured.match(/../gu) ?? [], (pair) =>
    Number.parseInt(pair, 16),
  );

  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

type Version = { readonly tag: "v1" } | { readonly tag: "v2"; readonly purpose: SealedAs };

function boundTo(purpose: SealedAs): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(`threadsift/sealed/${purpose}`);
}

function partsOf(value: string, version: "v1" | "v2") {
  const [tag, iv, encrypted, extra] = value.split(".");

  if (tag !== version || iv === undefined || encrypted === undefined || extra !== undefined) {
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

  const decrypted = async (value: string, version: Version): Promise<string | null> => {
    try {
      const parts = partsOf(value, version.tag);

      if (parts === null) return null;

      const algorithm =
        version.tag === "v1"
          ? { name: "AES-GCM", iv: parts.iv }
          : { name: "AES-GCM", iv: parts.iv, additionalData: boundTo(version.purpose) };

      return new TextDecoder().decode(await crypto.subtle.decrypt(algorithm, key, parts.encrypted));
    } catch {
      return null;
    }
  };

  const seal = async (value: string, purpose: SealedAs): Promise<string> => {
    const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));

    const encrypted = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: boundTo(purpose) },
      key,
      new TextEncoder().encode(value),
    );

    return `v2.${base64url(iv)}.${base64url(new Uint8Array(encrypted))}`;
  };

  return {
    seal,
    open: (value: string, purpose: SealedAs): Promise<string | null> =>
      decrypted(value, { tag: "v2", purpose }),
    resealed: async (value: string, purpose: SealedAs): Promise<string | null> => {
      const plain = await decrypted(value, { tag: "v1" });

      return plain === null ? null : seal(plain, purpose);
    },
  } as const;
}

export type Sealer = NonNullable<Awaited<ReturnType<typeof sealedSecrets>>>;
