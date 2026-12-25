import type { Digest } from "../../../core/contract/digest-schema.ts";
import { aliasAnswers } from "../../../core/contract/links.ts";
import { aliasedItem, namingOf } from "../../../core/kernel/link-naming.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { tokenIdOf } from "../../access/core/caller.ts";
import type { Caller } from "../../access/core/caller.ts";
import { refusedHost } from "./admission.ts";
import type { Existing, Saved } from "./item-queue.ts";
import { saveLinked } from "./item-save.ts";
import type { Refused } from "./paste-outcome.ts";
import { saveResolution } from "./short-link-save.ts";
import type { ShortLinkPaste } from "./short-link-save.ts";
import { resolverOf } from "./short-links-ahead.ts";
import type { Resolve } from "./short-links-ahead.ts";

export type SaveResult = Saved | Refused;

async function saveShortLink(
  ports: Ports,
  paste: Readonly<ShortLinkPaste>,
  shortLink: string,
  resolve: Resolve,
): Promise<Saved> {
  const { pasted, digest, existing, addedByToken } = paste;
  const known = await aliasedItem(ports.db, shortLink);

  if (known !== undefined && aliasAnswers(known.address)) {
    return (
      (await saveLinked(
        ports,
        { originalUrl: pasted, address: known.address, digest, addedByToken },
        known,
        existing,
      )) ?? saveShortLink(ports, paste, shortLink, resolve)
    );
  }

  const resolution = await resolve(pasted);

  return (
    (await saveResolution(ports, paste, resolution, known)) ??
    saveShortLink(ports, paste, shortLink, resolve)
  );
}

export async function saveItem(
  ports: Ports,
  absoluteUrl: string,
  digest: Digest | undefined,
  existing: Existing,
  caller: Caller,
  resolve: Resolve = resolverOf(ports.network),
): Promise<SaveResult> {
  const refused = refusedHost(absoluteUrl);

  if (refused !== null) return refused;

  const addedByToken = tokenIdOf(caller);

  const naming = await namingOf(ports.db, absoluteUrl);

  if (naming.kind === "alias") {
    return saveShortLink(
      ports,
      { pasted: absoluteUrl, digest, existing, addedByToken },
      naming.shortLink,
      resolve,
    );
  }

  return (
    (await saveLinked(
      ports,
      { originalUrl: absoluteUrl, address: absoluteUrl, digest, addedByToken },
      naming.link,
      existing,
    )) ?? saveItem(ports, absoluteUrl, digest, existing, caller, resolve)
  );
}
