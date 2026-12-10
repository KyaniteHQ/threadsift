import { and, eq, isNotNull } from "drizzle-orm";

import { fileRouteOf, itemFilesPrefix } from "../../../core/contract/file-keys.ts";
import { listedKeys } from "../../../core/kernel/file-pages.ts";
import type { JobPorts, JobWrites } from "../../../core/kernel/job-outcome.ts";
import { threads } from "../../../core/kernel/schema.ts";

export async function restoredAttribution(
  { db, files }: JobPorts,
  itemId: number,
): Promise<JobWrites> {
  const rows = await db
    .select({ generation: threads.generation, profiles: threads.xAttribution })
    .from(threads)
    .where(and(eq(threads.itemId, itemId), isNotNull(threads.xAttribution)));
  if (
    !rows.some(({ profiles }) =>
      Object.values(profiles ?? {}).some((profile) => profile.picture !== null),
    )
  ) {
    return [];
  }
  const present = new Set(
    (await listedKeys(files, itemFilesPrefix(itemId))).map((key) => fileRouteOf(key)),
  );
  return rows.flatMap(({ generation, profiles }) => {
    const entries = Object.entries(profiles ?? {});
    if (!entries.some(([, profile]) => profile.picture !== null && !present.has(profile.picture))) {
      return [];
    }
    const clean = Object.fromEntries(
      entries.map(([handle, profile]) => [
        handle,
        profile.picture !== null && !present.has(profile.picture)
          ? { ...profile, picture: null }
          : profile,
      ]),
    );
    return [
      db
        .update(threads)
        .set({ xAttribution: clean })
        .where(and(eq(threads.itemId, itemId), eq(threads.generation, generation))),
    ];
  });
}
