import type { SyncCrypto } from "./sync-crypto.ts";

const encoder = new TextEncoder();

const UNIT_BYTES_MAX = 3;

const scratch = new Uint8Array(65_536 * UNIT_BYTES_MAX);

export function utf8Length(text: string): number {
  return text.length * UNIT_BYTES_MAX <= scratch.length
    ? encoder.encodeInto(text, scratch).written
    : encoder.encode(text).length;
}

export function isLongerThan(text: string, bytes: number): boolean {
  return text.length * UNIT_BYTES_MAX > bytes && utf8Length(text) > bytes;
}

export function prefixWithin(text: string, bytes: number): string {
  const { read } = encoder.encodeInto(text, new Uint8Array(Math.max(0, bytes)));

  return text.slice(0, read);
}

export function joinedBytes(parts: ReadonlyArray<Uint8Array>): Uint8Array<ArrayBuffer> {
  const joined = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let at = 0;

  for (const part of parts) {
    joined.set(part, at);
    at += part.length;
  }

  return joined;
}

export function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function base64url(bytes: Uint8Array): string {
  return bytes.toBase64({ alphabet: "base64url", omitPadding: true });
}

export function fromBase64url(text: string): Uint8Array {
  return Uint8Array.fromBase64(text, { alphabet: "base64url" });
}

export function digestOf(crypto: SyncCrypto, value: string): string {
  return hex(crypto.sha256(value));
}

export function digestMatches(crypto: SyncCrypto, value: string, stored: string): boolean {
  return crypto.equal(crypto.sha256(value), Uint8Array.fromHex(stored));
}

export function randomSecret(bytes: number): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}
