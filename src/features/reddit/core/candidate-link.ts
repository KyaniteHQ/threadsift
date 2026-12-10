import { webUrlOf } from "../../../core/contract/addresses.ts";
import { fits } from "../../../core/contract/image-rules.ts";
import {
  hostOf,
  isRedditOrXLink,
  isRefusedLink,
  isVideoLink,
} from "../../../core/contract/links.ts";
import { scanMarkdown } from "../../../core/kernel/markdown-images.ts";

interface CandidatePost {
  readonly url: string | null;
  readonly text: string | null;
}

function isHopTarget(address: string): boolean {
  return (
    fits(address) &&
    !isRedditOrXLink(address) &&
    !hostOf(address).endsWith(".redd.it") &&
    !isVideoLink(address) &&
    !isRefusedLink(address)
  );
}

function firstTarget(addresses: ReadonlyArray<string | null>): string | null {
  for (const address of addresses) {
    const url = address === null ? null : webUrlOf(address);

    if (url !== null && isHopTarget(url.href)) return url.href;
  }

  return null;
}

export function chooseCandidateLink({ url, text }: Readonly<CandidatePost>): string | null {
  return firstTarget([url]) ?? (text === null ? null : firstTarget(scanMarkdown(text, true).links));
}

export function shownLinkOf(address: string | null): string | null {
  const url = address === null ? null : webUrlOf(address);

  return url !== null && fits(url.href) ? url.href : null;
}
