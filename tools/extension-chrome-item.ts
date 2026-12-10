import { z } from "zod";

import { present } from "./extension-store-access.ts";
import type { StoreAccess } from "./extension-store-access.ts";

export const CHROME = "Chrome Web Store";

const API = "https://chromewebstore.googleapis.com";
const HOLDING = new Set(["PENDING_REVIEW", "STAGED", "PUBLISHED", "PUBLISHED_TO_TESTERS"]);

export function isHoldingState(state: string): boolean {
  return HOLDING.has(state);
}

export interface ChromeRevision {
  readonly state: string;
  readonly versions: ReadonlyArray<string>;
}

export interface ChromeItem {
  readonly published: ChromeRevision | undefined;
  readonly submitted: ChromeRevision | undefined;
  readonly lastUpload: string | undefined;
  readonly takenDown: boolean;
  readonly warned: boolean;
}

const RevisionSchema = z
  .object({
    state: z.string(),
    distributionChannels: z.array(z.object({ crxVersion: z.string().optional() })).optional(),
  })
  .transform((revision): ChromeRevision => ({
    state: revision.state,
    versions: (revision.distributionChannels ?? []).flatMap((channel) =>
      channel.crxVersion === undefined ? [] : [channel.crxVersion],
    ),
  }))
  .optional();

const ItemSchema = z
  .object({
    publishedItemRevisionStatus: RevisionSchema,
    submittedItemRevisionStatus: RevisionSchema,
    lastAsyncUploadState: z.string().optional(),
    takenDown: z.boolean().optional(),
    warned: z.boolean().optional(),
  })
  .transform((item): ChromeItem => ({
    published: item.publishedItemRevisionStatus,
    submitted: item.submittedItemRevisionStatus,
    lastUpload: item.lastAsyncUploadState,
    takenDown: item.takenDown === true,
    warned: item.warned === true,
  }));

export function chromeUrl(access: Readonly<StoreAccess>, method: string, upload = false): string {
  return `${API}/${upload ? "upload/" : ""}v2/publishers/${access.chromePublisher}/items/${access.chromeExtension}:${method}`;
}

export function readChromeItem(
  access: Readonly<StoreAccess>,
  authorization: string,
  deadlineMs = Infinity,
): Promise<ChromeItem> {
  return present(
    {
      store: CHROME,
      url: chromeUrl(access, "fetchStatus"),
      headers: { authorization },
      deadlineMs,
    },
    ItemSchema,
  );
}

export function holdsVersion(item: Readonly<ChromeItem>, version: string): boolean {
  return [item.published, item.submitted].some(
    (revision) =>
      revision !== undefined &&
      isHoldingState(revision.state) &&
      revision.versions.includes(version),
  );
}
