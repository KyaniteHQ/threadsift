import { z } from "zod";

import { underLock } from "../base/named-lock.ts";
import { local, readStorage, unstore } from "../base/storage-change.ts";
import { linkRunKey, linkRunKeys, writeEntry } from "../data/library-entries.ts";
import { SENT, unsent } from "./batch-run.ts";
import type { Progress } from "./batch-run.ts";

const StoredSchema = z.object({ links: z.array(z.string()), sent: z.array(z.enum(SENT)) });

export interface LinkRun {
  readonly key: string;
  readonly links: ReadonlyArray<string>;
  readonly progress: Progress;
}

export function keepRun(database: string, { key, links, progress }: LinkRun): void {
  writeEntry(database, key, JSON.stringify({ links, sent: progress.sent.map(({ as }) => as) }));
}

export function forgetRun(key: string): void {
  unstore(local, key);
}

function keptRun(key: string): LinkRun | null {
  return readStorage(() => {
    const { links, sent } = StoredSchema.parse(JSON.parse(localStorage.getItem(key) ?? "null"));

    return {
      key,
      links,
      progress: {
        left: links.slice(sent.length),
        sent: sent.map((as, at) => ({ url: links[at] ?? "", as })),
        doubted: true,
      },
    };
  }, null);
}

export function newRun(database: string, links: ReadonlyArray<string>): LinkRun {
  const all = new Set(links);

  for (const key of linkRunKeys(database)) {
    if (keptRun(key)?.progress.left.every((link) => all.has(link)) === true) forgetRun(key);
  }

  return { key: linkRunKey(database, Date.now()), links, progress: unsent(links) };
}

export function whileItRuns(run: LinkRun, send: (from: Progress) => Promise<void>): Promise<void> {
  return underLock(run.key, () => {
    const kept = keptRun(run.key)?.progress;
    const isFurther = kept !== undefined && kept.sent.length > run.progress.sent.length;

    return send(isFurther ? kept : run.progress);
  });
}

export function whenLeft(database: string, found: (run: LinkRun) => void): void {
  for (const key of linkRunKeys(database)) {
    void underLock(key, () => {
      const run = keptRun(key);

      if (run !== null && run.progress.left.length > 0) found(run);
    });
  }
}
