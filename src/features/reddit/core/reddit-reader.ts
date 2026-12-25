import { parseLink, redditRefOf } from "../../../core/contract/links.ts";
import type { RedditRef } from "../../../core/contract/links.ts";
import type { ClaimingReader } from "../../media/core/source-reader.ts";
import { holdsNoThread } from "../../thread/core/thread-store.ts";
import { fetchedOfOembed } from "./oembed-details.ts";
import { redditClosed, redditClosing } from "./reddit-account-queue.ts";
import { fetchedWithThread } from "./reddit-fetch.ts";

function takenRef(address: string): RedditRef {
  const ref = redditRefOf(address);

  if (ref === null) throw new Error("The Reddit reader takes only a post or a comment");

  return ref;
}

export const redditReader: ClaimingReader = {
  takes: (address) => redditRefOf(address) !== null,
  details: ({ network }, address, _attempts, deadline) =>
    fetchedOfOembed(network, parseLink(address).normalizedUrl, deadline),
  opened: (ports, job) =>
    Promise.resolve({
      kind: "readable",
      pluginsFirst: () => holdsNoThread(ports.db, job.itemId),
      read: async (deadline) => ({
        kind: "fetched",
        fetched: await fetchedWithThread(ports, job, takenRef(job.address), deadline),
      }),
    }),
  closing: redditClosing,
  closed: redditClosed,
};
