import { z } from "zod";

import { isHttpsOrLoopback, resolveUrl } from "../../core/contract/addresses.ts";
import { COPY_SETTINGS } from "../../core/contract/daily-copy-contract.ts";
import type { CopyDestination, CopySetting } from "../../core/contract/daily-copy-contract.ts";
import { withoutTrailingSlashes } from "../../core/contract/provider-families.ts";

function endpointOf(configured: string): string | null {
  const url = resolveUrl(configured);

  return url !== null && url.href === `${url.origin}${url.pathname}` && isHttpsOrLoopback(url)
    ? withoutTrailingSlashes(url.href)
    : null;
}

const BucketSettingsSchema = z.object({
  THREADSIFT_BACKUP_ENDPOINT: z.string().transform(endpointOf).pipe(z.string()),
  THREADSIFT_BACKUP_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/u),
  THREADSIFT_BACKUP_ACCESS_KEY_ID: z.string(),
  THREADSIFT_BACKUP_SECRET_ACCESS_KEY: z.string(),
});

export function copyDestinationOf(
  variables: Readonly<Partial<Record<CopySetting, string | undefined>>>,
): CopyDestination {
  const { data, error } = BucketSettingsSchema.safeParse(variables);

  if (error !== undefined) {
    const unusable = new Set(error.issues.map(({ path: [name] }) => name));

    return { kind: "none", missing: COPY_SETTINGS.filter((name) => unusable.has(name)) };
  }

  return {
    kind: "bucket",
    place: `${data.THREADSIFT_BACKUP_ENDPOINT}/${data.THREADSIFT_BACKUP_BUCKET}/`,
    accessKeyId: data.THREADSIFT_BACKUP_ACCESS_KEY_ID,
    secretAccessKey: data.THREADSIFT_BACKUP_SECRET_ACCESS_KEY,
  };
}
