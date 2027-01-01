import { isIpLiteral, isLocalhostName } from "../../../core/contract/addresses.ts";
import { base64url } from "../../../core/contract/encoding.ts";
import type { SyncCrypto } from "../../../core/contract/sync-crypto.ts";
import { originsAt, sentByOwnPage } from "./own-origin.ts";
import type { Sender } from "./own-origin.ts";

function canHoldPasskeys(origin: string): boolean {
  const { protocol, hostname } = new URL(origin);

  return isLocalhostName(hostname) || (protocol === "https:" && !isIpLiteral(hostname));
}

export function passkeyOriginsAt(
  urlHost: string,
  publicOrigin: string | null,
): ReadonlyArray<string> {
  return originsAt(urlHost).filter(
    (origin) => canHoldPasskeys(origin) && (publicOrigin === null || origin === publicOrigin),
  );
}

export function passkeyOriginOf(sender: Sender, publicOrigin: string | null): string | null {
  const { origin, urlHost } = sender;

  return origin !== undefined &&
    sentByOwnPage(sender) &&
    passkeyOriginsAt(urlHost, publicOrigin).includes(origin)
    ? origin
    : null;
}

export const rpIdOf = (origin: string) => new URL(origin).hostname;

export function passkeyUserId(crypto: SyncCrypto, identity: string, origin: string): string {
  return base64url(crypto.sha256(`threadsift/passkey-user/${identity}/${origin}`));
}
