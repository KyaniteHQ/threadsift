import { eq, sql } from "drizzle-orm";

import type { Digest } from "../../../core/contract/digest-schema.ts";
import { utf8Length } from "../../../core/contract/encoding.ts";
import { byteSize } from "../../../core/contract/format.ts";
import { parseLink } from "../../../core/contract/links.ts";
import {
  PAGE_BYTES,
  PAGE_LINK_BYTES,
  pageBytes,
  pageRefusal,
} from "../../../core/contract/supplied-page.ts";
import type { SuppliedPage } from "../../../core/contract/supplied-page.ts";
import { storedLink } from "../../../core/kernel/link-naming.ts";
import type { Invalid, Refused, ThreadKept, TooLarge } from "../../../core/kernel/paste-outcome.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { items } from "../../../core/kernel/schema.ts";
import { tokenIdOf } from "../../access/core/caller.ts";
import type { Caller } from "../../access/core/caller.ts";
import { refusedHost } from "../../item/core/admission.ts";
import { savePaged } from "./item-save.ts";
import type { Saved } from "./item-save.ts";
import type { ContentPolicy, NeedsDelete } from "./thread-requirements.ts";

export type PageSaveResult =
  | NeedsDelete
  | Saved
  | Refused
  | Invalid<"page">
  | TooLarge<"page">
  | ThreadKept;

const NOT_A_PAGE_LINK =
  "only a link to an article, another web page, or a Reddit post or comment takes a page";

const SHORTENED_LINK_PAGE =
  "a short link or a Reddit share link takes no page; send the page at the address the link leads to, or send the link alone";

const LONG_LINK_PAGE = `a link, or a saved link of the Item, longer than ${byteSize(PAGE_LINK_BYTES)} takes no page; send the link alone`;

export function pageLinkRefusal(absoluteUrl: string): Invalid<"page"> | null {
  return utf8Length(absoluteUrl) > PAGE_LINK_BYTES ||
    utf8Length(parseLink(absoluteUrl).normalizedUrl) > PAGE_LINK_BYTES
    ? { kind: "invalid", field: "page", reason: LONG_LINK_PAGE }
    : null;
}

export async function savePage(
  ports: Ports,
  absoluteUrl: string,
  digest: Digest | undefined,
  page: SuppliedPage,
  caller: Caller,
  policy: ContentPolicy,
): Promise<PageSaveResult> {
  const refused = refusedHost(absoluteUrl);

  if (refused !== null) return refused;

  const code = pageRefusal(absoluteUrl);
  if (code !== null) {
    return {
      kind: "invalid",
      field: "page",
      reason: code === "unsupported-short" ? SHORTENED_LINK_PAGE : NOT_A_PAGE_LINK,
      code,
    };
  }

  const long = pageLinkRefusal(absoluteUrl);

  if (long !== null) return long;

  if (pageBytes(page) > PAGE_BYTES) return { kind: "too-large", field: "page" };

  const link = await storedLink(ports.db, absoluteUrl);

  const [held] = await ports.db
    .select({ bytes: sql<number>`length(cast(${items.originalUrl} as blob))` })
    .from(items)
    .where(eq(items.normalizedUrl, link.normalizedUrl));

  if (utf8Length(link.normalizedUrl) > PAGE_LINK_BYTES || (held?.bytes ?? 0) > PAGE_LINK_BYTES) {
    return { kind: "invalid", field: "page", reason: LONG_LINK_PAGE };
  }

  const saved = await savePaged(
    ports,
    { originalUrl: absoluteUrl, address: absoluteUrl, digest, addedByToken: tokenIdOf(caller) },
    link,
    page,
    policy,
  );

  return saved ?? { kind: policy === "only-without-content" ? "needs-delete" : "thread-kept" };
}
