import { xNormalizedUrl } from "../../../core/contract/links.ts";

export const X_EMBED = "https://publish.x.com/oembed";

export function xEmbedAddress(postId: string): string {
  return `${X_EMBED}?url=${encodeURIComponent(xNormalizedUrl(postId))}&omit_script=1`;
}
