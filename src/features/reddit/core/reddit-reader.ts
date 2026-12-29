import { parseLink } from "../../../core/contract/links.ts";
import type { ClaimingReader } from "../../source/core/source-reader.ts";
import { fetchedOfOembed } from "./oembed-details.ts";

export const redditReader: ClaimingReader = {
  takes: (address) => parseLink(address).source === "reddit",
  details: ({ network }, address, _attempts, deadline) =>
    fetchedOfOembed(network, parseLink(address).normalizedUrl, deadline),
};
