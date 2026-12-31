import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { SuppliedDigest } from "../../../core/contract/digest-schema.ts";
import { utf8Length } from "../../../core/contract/encoding.ts";
import { byteSize } from "../../../core/contract/format.ts";
import { itemAddressFor } from "../../../core/contract/link-place.ts";
import { parseLink } from "../../../core/contract/links.ts";
import type { Link } from "../../../core/contract/links.ts";
import {
  PAGE_BYTES,
  PAGE_LINK_BYTES,
  pageBytes,
  pageRefusal,
} from "../../../core/contract/supplied-page.ts";
import type { SuppliedPage } from "../../../core/contract/supplied-page.ts";
import { evenIfOvertaken } from "../../../core/kernel/guards.ts";
import { holdsNoOtherItem, storedAddresses, storedLink } from "../../../core/kernel/link-naming.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { tokenIdOf } from "../../access/core/caller.ts";
import type { Caller } from "../../access/core/caller.ts";
import { holdsNoContent } from "../../item/core/address-conditions.ts";
import { refusedHost } from "./admission.ts";
import { holdsEveryItem } from "./item-held.ts";
import type { Paste, Saved } from "./item-queue.ts";
import { LONG_SAVED_LINK, heldItem, savePaged } from "./item-save.ts";
import type { Invalid, Refused, TooLarge } from "./paste-outcome.ts";
import type { ContentPolicy, NeedsDelete } from "./thread-requirements.ts";

export type PageSaveResult = NeedsDelete | Saved | Refused | Invalid<"page"> | TooLarge<"page">;

const NOT_A_PAGE_LINK = "only a link to an article or another web page takes a page";

const SHORTENED_LINK_PAGE =
  "a short link takes no page; send the page at the address the link leads to, or send the link alone";

const LONG_LINK_PAGE = `a link, or a saved link of the Item, longer than ${byteSize(PAGE_LINK_BYTES)} takes no page; send the link alone`;

const LONG_LINK: Invalid<"page"> = { kind: "invalid", field: "page", reason: LONG_LINK_PAGE };

function storedLinkRefusal(...stored: ReadonlyArray<string>): Invalid<"page"> | null {
  return stored.some((link) => utf8Length(link) > PAGE_LINK_BYTES) ? LONG_LINK : null;
}

export function pageLinkRefusal(absoluteUrl: string): Invalid<"page"> | null {
  return utf8Length(absoluteUrl) > PAGE_LINK_BYTES
    ? LONG_LINK
    : storedLinkRefusal(parseLink(absoluteUrl).normalizedUrl);
}

async function savedAt(
  ports: Ports,
  link: Readonly<Link>,
  paste: Readonly<Paste>,
  page: SuppliedPage,
  { policy, standing }: Readonly<{ policy: ContentPolicy; standing: SQL }>,
): Promise<Saved | Invalid<"page"> | null> {
  const allowed =
    policy === "only-without-content"
      ? holdsNoContent(link.normalizedUrl)
      : evenIfOvertaken(sql`1`);
  const saved = await savePaged(ports, paste, link, page, sql`${allowed} and ${standing}`);

  return saved === LONG_SAVED_LINK ? LONG_LINK : saved;
}

async function savedInto(
  ports: Ports,
  link: Readonly<Link>,
  paste: Readonly<Paste>,
  page: SuppliedPage,
): Promise<Saved | Invalid<"page">> {
  const { normalizedUrl } = link;
  const filled = await savedAt(ports, link, { ...paste, address: normalizedUrl }, page, {
    policy: "only-without-content",
    standing: holdsEveryItem(ports.db, [normalizedUrl]),
  });

  return filled ?? { ...(await heldItem(ports, normalizedUrl, paste.address)), unchanged: true };
}

export async function savePage(
  ports: Ports,
  absoluteUrl: string,
  digest: SuppliedDigest | undefined,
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

  if (pageBytes(page) > PAGE_BYTES) return { kind: "too-large", field: "page" };

  const link = await storedLink(ports.db, absoluteUrl);

  const originalUrl = itemAddressFor(absoluteUrl, "owner");
  const stored = storedLinkRefusal(link.normalizedUrl, originalUrl);

  if (stored !== null) return stored;

  const { db } = ports;
  const paste = { originalUrl, address: absoluteUrl, digest, addedByToken: tokenIdOf(caller) };
  const asked = { ...link, address: absoluteUrl };
  const isAlone = holdsNoOtherItem(db, asked);
  const saved = await savedAt(ports, link, paste, page, { policy, standing: isAlone });

  if (saved !== null) return saved;

  const held = (await storedAddresses(db, [asked])).get(link.normalizedUrl);
  const isEarlier = held !== undefined && held.normalizedUrl !== link.normalizedUrl;
  const found = isEarlier ? { ...link, normalizedUrl: held.normalizedUrl } : link;

  if (held?.isOtherSpelling === true) return savedInto(ports, found, paste, page);

  const again =
    policy === "replace" || isEarlier
      ? await savedAt(ports, found, paste, page, {
          policy,
          standing: isEarlier ? holdsEveryItem(db, [held.normalizedUrl]) : isAlone,
        })
      : null;

  if (again !== null) return again;

  if (policy === "replace") throw new Error("the Item of a page changed twice during its save");

  return { kind: "needs-delete" };
}
