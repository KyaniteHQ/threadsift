import type { Overview } from "../../../core/contract/topic-overview-contract.ts";
import { jobIsOpen } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { libraryChanged, showsLibrary } from "../../../core/library-hold/library-identity.ts";
import type { ShownLibrary } from "../../../core/library-hold/library-identity.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import type { Side } from "./merge-unit.ts";
import { startOverview } from "./overview-start.ts";
import { topicOfKey } from "./topic-lookup.ts";
import { overviewOpened } from "./topic-overview-lifecycle.ts";
import { readTopicOverview } from "./topic-page.ts";

type OverviewRetry =
  | { readonly outcome: "started"; readonly overview: Overview }
  | {
      readonly outcome:
        | "unknown-topic"
        | "no-provider"
        | "no-items"
        | "restoring"
        | "library-changed";
    };

async function refusedAs(
  outcome: "restoring" | "unknown-topic",
  db: Database,
  shown: ShownLibrary,
): Promise<OverviewRetry> {
  return { outcome: (await libraryChanged(db, shown)) ? "library-changed" : outcome };
}

async function retryingTopic(
  ports: Ports,
  topic: Readonly<Side>,
  shown: ShownLibrary,
): Promise<OverviewRetry> {
  const { db } = ports;
  const result = await startOverview(ports, topic.id, { library: showsLibrary(shown) });

  switch (result.kind) {
    case "no-provider":
    case "no-items":
    case "library-changed":
      return { outcome: result.kind };
    case "restoring":
      return refusedAs("restoring", db, shown);
    case "stale":
      return (await libraryChanged(db, shown))
        ? { outcome: "library-changed" }
        : retryingTopic(ports, topic, shown);
    case "open": {
      const retried = await whileOpen(() =>
        heldBatch(
          db,
          [overviewOpened(db, topic.id, jobIsOpen(result.jobId))] as const,
          showsLibrary(shown),
        ),
      );

      if (isClosed(retried)) return refusedAs("restoring", db, shown);

      if (retried === null) return { outcome: "library-changed" };
      break;
    }
    case "started":
      break;
    default: {
      const exhaustive: never = result;
      throw new Error(JSON.stringify(exhaustive));
    }
  }

  return { outcome: "started", overview: (await readTopicOverview(db, topic.id)).overview };
}

export async function retryOverview(
  ports: Ports,
  keyText: string,
  shown: ShownLibrary,
): Promise<OverviewRetry> {
  const topic = await topicOfKey(ports.db, keyText);

  if (topic !== null) return retryingTopic(ports, topic, shown);

  return refusedAs("unknown-topic", ports.db, shown);
}
