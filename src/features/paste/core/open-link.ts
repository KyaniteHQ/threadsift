import { SOURCE_OF_KIND } from "../../../core/contract/item-contract.ts";
import {
  isInRepository,
  isRedditOrXLink,
  isRedditShareLink,
  needsResolving,
  parseLink,
  statusIdOf,
} from "../../../core/contract/links.ts";
import type { Link } from "../../../core/contract/links.ts";
import { LINK_OPENING_MS, OPENING_DEADLINE_MS } from "../../../core/contract/request-waits.ts";
import type { WaitingState } from "../../../core/contract/waiting-contract.ts";
import { guardedFetch } from "../../../core/kernel/fetch-guard.ts";
import type { FetchPolicy, GuardOutcome } from "../../../core/kernel/fetch-guard.ts";
import { followingShortLinks } from "../../../core/kernel/fetch-policies.ts";
import type { Network } from "../../../core/kernel/network.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { isClaimed } from "../../fetch/core/plugin-fetch.ts";
import { repositoryAsked } from "../../github/core/repository-asked.ts";
import { redditEmbedAddress } from "../../reddit/core/oembed-details.ts";
import { xEmbedAddress } from "../../x/core/x-embed-address.ts";

const OPENED_AT_ONCE = 5;
const CLAIM_MS = LINK_OPENING_MS / 2;

const GONE_STATUSES: ReadonlySet<number> = new Set([404, 410]);

const UNREACHED_STATUSES: ReadonlySet<number> = new Set([
  502, 504, 520, 521, 522, 523, 524, 525, 526, 527, 530,
]);

const LINK_POLICY: FetchPolicy<string> = {
  stopAt: isRedditOrXLink,
  body: followingShortLinks("skip"),
  answerStatus: (_response, url) => Promise.resolve(url),
};

const FIRST_ANSWER: FetchPolicy<string> = { stopAt: () => true, body: () => "skip" };

type OpeningPorts = Pick<Ports, "db" | "fetchers" | "network" | "secrets">;

export type Opening =
  | { readonly kind: "exists"; readonly address: string; readonly isPrivate?: true }
  | { readonly kind: "unsaved"; readonly state: WaitingState; readonly address: string };

export type Opened = Extract<Opening, { kind: "exists" }>;

export function openedLink(link: Readonly<Link>, { isPrivate }: Opened): Link {
  return isPrivate === true && isInRepository(link.normalizedUrl)
    ? { ...link, kind: "github-repo", source: SOURCE_OF_KIND["github-repo"] }
    : link;
}

export type UnsavedOpening = Extract<Opening, { kind: "unsaved" }>;

const existing = (address: string): Opened => ({ kind: "exists", address });

const unopened = (address: string): UnsavedOpening => unsaved("unopened", address);

function unsaved(state: WaitingState, address: string): UnsavedOpening {
  return { kind: "unsaved", state, address };
}

type Failed = Extract<GuardOutcome<string>, { kind: "failed" }>;

function embedAddressOf(address: string): string | null {
  const { source, normalizedUrl } = parseLink(address);
  const postId = statusIdOf(address);

  if (postId !== null) return xEmbedAddress(postId);

  return source === "reddit" ? redditEmbedAddress(normalizedUrl) : null;
}

const isRepository = (address: string): boolean =>
  parseLink(address).kind === "github-repo" || isInRepository(address);

interface Asking {
  readonly ports: OpeningPorts;
  readonly deadline: AbortSignal;
  readonly isCut: () => boolean;
}

function answerOf(outcome: Failed, address: string): Opening {
  if (outcome.reason !== "status") {
    if (outcome.reason === "refused") return unsaved("refused", address);

    if (outcome.reason === "unsupported" && !needsResolving(address)) return existing(address);

    return unsaved(outcome.noHost === true ? "no-host" : "unreached", address);
  }

  const answered = needsResolving(address) ? (outcome.answer ?? address) : address;

  if (GONE_STATUSES.has(outcome.httpStatus)) return unsaved("not-found", answered);

  return UNREACHED_STATUSES.has(outcome.httpStatus) || needsResolving(answered)
    ? unsaved("unreached", address)
    : existing(answered);
}

async function embedOpened(
  { ports, deadline, isCut }: Asking,
  address: string,
  embedAddress: string,
): Promise<Opening> {
  const outcome = await guardedFetch(ports.network, embedAddress, FIRST_ANSWER, deadline);

  if (outcome.kind !== "failed") return existing(address);

  if (outcome.reason !== "status") {
    return isCut() ? unsaved("unreached", address) : existing(address);
  }

  return GONE_STATUSES.has(outcome.httpStatus) ? unsaved("not-found", address) : existing(address);
}

async function repositoryOpened({ ports, deadline }: Asking, address: string): Promise<Opening> {
  const asked = await repositoryAsked(ports, parseLink(address).normalizedUrl, deadline);

  if (asked === "private") return { ...existing(address), isPrivate: true };
  if (asked === "public") {
    return isInRepository(address) ? unsaved("not-found", address) : existing(address);
  }

  return unsaved(asked === "unanswered" ? "unreached" : asked, address);
}

async function opened(asking: Asking, address: string, again = true): Promise<Opening> {
  const { ports, deadline } = asking;
  const embedAddress = embedAddressOf(address);

  if (embedAddress !== null) return embedOpened(asking, address, embedAddress);

  const isShort = needsResolving(address);

  const claiming = AbortSignal.any([deadline, AbortSignal.timeout(CLAIM_MS)]);

  if (!isShort && (await isClaimed(ports.fetchers, address, claiming))) return existing(address);

  const shareLink = isRedditShareLink(address);
  const policy = shareLink ? FIRST_ANSWER : LINK_POLICY;
  const outcome = await guardedFetch(ports.network, address, policy, deadline);

  if (outcome.kind === "failed") {
    const answer = answerOf(outcome, address);

    return answer.kind === "unsaved" && answer.state === "not-found" && isRepository(answer.address)
      ? repositoryOpened(asking, answer.address)
      : answer;
  }

  if (!isShort) return existing(address);

  const { url } = outcome;

  if (isRedditShareLink(url) && again) return opened(asking, url, !shareLink);

  if (needsResolving(url) || (shareLink && embedAddressOf(url) === null)) {
    return unsaved("unreached", address);
  }

  return isRedditOrXLink(url) ? opened(asking, url) : existing(url);
}

export async function openedLinks(
  ports: OpeningPorts,
  addresses: ReadonlyArray<string>,
  requestLimit: number,
): Promise<(address: string) => Opening> {
  const all = AbortSignal.timeout(OPENING_DEADLINE_MS);
  const links = new Map<string, string>();
  const openings = new Map<string, Opening>();

  for (const address of addresses) {
    const { normalizedUrl } = parseLink(address);

    if (!links.has(normalizedUrl)) links.set(normalizedUrl, address);
  }

  const waiting = [...links];
  let left = requestLimit;

  const openedWithin = async (address: string): Promise<Opening> => {
    let started = false;
    let refused = false;
    const isCut = () => refused || all.aborted;
    const network: Network = {
      ...ports.network,
      get: (url, signal, headers) => {
        refused = left === 0;

        if (refused) return Promise.reject(new Error("the requests of this call are spent"));

        left -= 1;
        started = true;

        return ports.network.get(url, signal, headers);
      },
    };
    const deadline = AbortSignal.any([all, AbortSignal.timeout(LINK_OPENING_MS)]);
    const opening = await opened({ ports: { ...ports, network }, deadline, isCut }, address);

    return opening.kind === "unsaved" && opening.state === "unreached" && !started
      ? unopened(address)
      : opening;
  };

  const work = async (): Promise<void> => {
    for (let link = waiting.shift(); link !== undefined; link = waiting.shift()) {
      if (all.aborted || left === 0) return;

      const [normalizedUrl, address] = link;

      // oxlint-disable-next-line eslint/no-await-in-loop -- One worker opens one link at a time.
      openings.set(normalizedUrl, await openedWithin(address));
    }
  };

  await Promise.all(Array.from({ length: OPENED_AT_ONCE }, work));

  return (address) => openings.get(parseLink(address).normalizedUrl) ?? unopened(address);
}
