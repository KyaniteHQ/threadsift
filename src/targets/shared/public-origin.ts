import { LOOPBACK_HOSTNAMES, isRefusedHost } from "../../core/contract/addresses.ts";
import { BOT_RELEASE_ORIGIN } from "../../core/contract/bot-install-contract.ts";
import { X_API_ORIGIN } from "../../core/contract/x-api-contract.ts";

type OriginVariable = "THREADSIFT_PUBLIC_ORIGIN" | "THREADSIFT_X_API_ORIGIN";

class OriginInvalid extends Error {}

function invalidOrigin(variable: OriginVariable): OriginInvalid {
  const loopback = new Intl.ListFormat("en", { type: "disjunction" }).format(LOOPBACK_HOSTNAMES);

  return new OriginInvalid(
    `${variable} must be one origin: an https:// address with no credentials, path, query or fragment, or an http:// address on ${loopback}. Fix or remove the setting and start again.`,
  );
}

function isOriginOnly(
  url: Readonly<Pick<URL, "href" | "origin" | "protocol" | "hostname">>,
): boolean {
  if (url.href !== `${url.origin}/`) return false;

  return (
    url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK_HOSTNAMES.has(url.hostname))
  );
}

function originOf(configured: string, variable: OriginVariable): string {
  const url = URL.canParse(configured) ? new URL(configured) : null;

  if (url === null || !isOriginOnly(url)) throw invalidOrigin(variable);

  return url.origin;
}

export function publicOriginOf(configured: string | undefined): string | null {
  return configured === undefined ? null : originOf(configured, "THREADSIFT_PUBLIC_ORIGIN");
}

const BOT_RELEASE_ORIGIN_INVALID =
  "THREADSIFT_BOT_RELEASE_ORIGIN must be one https:// address with no credentials, path, query or fragment, on a host the Instance may fetch. An http:// address and a loopback or private host are refused, because the release check reads the address over the public network. Fix or remove the setting and start again.";

export function botReleaseOriginOf(configured: string | undefined): string {
  if (configured === undefined) return BOT_RELEASE_ORIGIN;

  const url = URL.canParse(configured) ? new URL(configured) : null;

  if (
    url === null ||
    url.protocol !== "https:" ||
    url.href !== `${url.origin}/` ||
    isRefusedHost(url.hostname)
  ) {
    throw new OriginInvalid(BOT_RELEASE_ORIGIN_INVALID);
  }

  return url.origin;
}

export function xApiOriginOf(configured: string | undefined): string {
  return configured === undefined ? X_API_ORIGIN : originOf(configured, "THREADSIFT_X_API_ORIGIN");
}
