import { z } from "zod";

import { local, storedText, unstore } from "../base/storage-change.ts";
import { acrossTabs } from "../data/entered-library.ts";
import { linkRunKey, linkRunKeys, writeLinkRun } from "../data/library-entries.ts";
import { SENT } from "./batch-run.ts";
import type { Progress } from "./batch-run.ts";

const StoredSchema = z.object({ links: z.array(z.string()), sent: z.array(z.enum(SENT)) });

export interface LinkRun {
  readonly key: string;
  readonly links: ReadonlyArray<string>;
  readonly progress: Progress;
}

export function newRunKey(database: string): string {
  return linkRunKey(database, Date.now());
}

export function keepRun(database: string, { key, links, progress }: LinkRun): void {
  writeLinkRun(database, key, JSON.stringify({ links, sent: progress.sent.map(({ as }) => as) }));
}

export function forgetRun({ key }: Pick<LinkRun, "key">): void {
  unstore(local, key);
}

export function whileItRuns(key: string, run: () => Promise<void>): Promise<void> {
  return acrossTabs(run, key);
}

function keptRun(key: string): LinkRun | null {
  const text = storedText(local, key);

  if (text === null || text === undefined) return null;

  try {
    const { links, sent } = StoredSchema.parse(JSON.parse(text));

    return {
      key,
      links,
      progress: {
        left: links.slice(sent.length),
        sent: sent.map((as, at) => ({ url: links[at] ?? "", as })),
        doubted: true,
      },
    };
  } catch {
    return null;
  }
}

export function whenLeft(database: string, found: (run: LinkRun) => void): void {
  for (const key of linkRunKeys(database)) {
    void acrossTabs(() => {
      const run = keptRun(key);

      if (run !== null && run.progress.left.length > 0) found(run);
    }, key);
  }
}
