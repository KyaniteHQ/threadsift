import {
  isRedditOrXLink,
  isRedditShareLink,
  isShortLink,
  parseLink,
} from "../../../core/contract/links.ts";
import { guardedFetch, loggedFailureOf } from "../../../core/kernel/fetch-guard.ts";
import type { FetchPolicy } from "../../../core/kernel/fetch-guard.ts";
import { followingShortLinks } from "../../../core/kernel/fetch-policies.ts";
import type { Network } from "../../../core/kernel/network.ts";
import type { Concluded } from "../../source/core/details.ts";

export type ShortLinkResolution =
  | { readonly kind: "resolved"; readonly address: string }
  | { readonly kind: "failed"; readonly fetched: Exclude<Concluded, { status: "ok" }> };

const RESOLVE_POLICY: FetchPolicy = {
  stopAt: isRedditOrXLink,
  body: followingShortLinks("skip"),
};

const SHARE_LINK_POLICY: FetchPolicy = {
  stopAt: () => true,
  body: (url) => (isShortLink(url) ? "read" : "skip"),
};

const NOT_A_POST_OR_COMMENT: ShortLinkResolution = {
  kind: "failed",
  fetched: { status: "unresolved" },
};

async function resolvedHop(
  network: Network,
  address: string,
  deadline: AbortSignal,
): Promise<ShortLinkResolution> {
  const shareLink = isRedditShareLink(address);

  const outcome = await guardedFetch(
    network,
    address,
    shareLink ? SHARE_LINK_POLICY : RESOLVE_POLICY,
    deadline,
  );

  if (outcome.kind === "failed") {
    return { kind: "failed", fetched: { status: loggedFailureOf(outcome) } };
  }

  return shareLink && parseLink(outcome.url).source !== "reddit"
    ? NOT_A_POST_OR_COMMENT
    : { kind: "resolved", address: outcome.url };
}

export async function resolveShortLink(
  network: Network,
  address: string,
  deadline: AbortSignal,
): Promise<ShortLinkResolution> {
  const resolved = await resolvedHop(network, address, deadline);

  return resolved.kind === "resolved" && isRedditShareLink(resolved.address)
    ? resolvedHop(network, resolved.address, deadline)
    : resolved;
}
