import { and, count, desc } from "drizzle-orm";

import { openedXReaders, xReaderReads } from "../../features/x/core/x-reader.ts";
import type { OpenedXReaders } from "../../features/x/core/x-reader.ts";
import {
  creditDaysLeft,
  xCreditRead,
  xReadsWaiting,
} from "../../features/x/core/x-service-trouble.ts";
import { PROVIDER_FAILURES } from "../contract/digest-failure.ts";
import type { ServiceTrouble, WaitingLinks } from "../contract/waiting-contract.ts";
import { X_READER_FAILURES } from "../contract/x-read-note.ts";
import { owedByProvider } from "../digest-state/digest-sweep.ts";
import type { Ports } from "../kernel/ports.ts";
import { providerSet } from "../kernel/provider-saved.ts";
import { items } from "../schema/schema.ts";
import { waitingPageOf, waitingRead, waitingTotalRead } from "../waiting-links/waiting-rows.ts";
import { noticeReads, noticesOf } from "./library-notices.ts";

type Counted = ReadonlyArray<Readonly<{ cause: string | null; waiting: number }>>;

function troubleOf<const Service extends string, const Cause extends string>(
  service: Service,
  causes: ReadonlyArray<Cause>,
  counted: Counted,
) {
  const known = counted.filter((row): row is typeof row & { cause: Cause } =>
    causes.some((each) => each === row.cause),
  );
  const waiting = counted.reduce((sum, row) => sum + row.waiting, 0);

  return known.slice(0, 1).map(({ cause }) => ({ service, cause, waiting }));
}

function xTroubleOf(
  tried: OpenedXReaders["tried"],
  counted: Counted,
): ReadonlyArray<ServiceTrouble> {
  switch (tried) {
    case "grok-bot":
      return troubleOf(tried, X_READER_FAILURES[tried], counted);
    case "x-api":
      return troubleOf(tried, X_READER_FAILURES[tried], counted);
    case null:
      return [];
    default:
      return tried satisfies never;
  }
}

export async function whatWaits(
  ports: Readonly<Pick<Ports, "config" | "crypto" | "db" | "secrets">>,
  session: string | undefined,
  now: number,
): Promise<WaitingLinks> {
  const { db, secrets } = ports;
  const [links, [waiting], reads, digests, [credit], chosen, savedApi, savedBot, ...rows] =
    await db.batch([
      waitingRead(db, null),
      waitingTotalRead(db),
      xReadsWaiting(db),
      db
        .select({ cause: items.digestMarker, waiting: count() })
        .from(items)
        .where(and(owedByProvider(), providerSet()))
        .groupBy(items.digestMarker)
        .orderBy(desc(count())),
      xCreditRead(db, now),
      ...xReaderReads(db),
      ...noticeReads(ports, session, now),
    ] as const);
  const days = creditDaysLeft(credit);
  const readers = await openedXReaders(secrets, [chosen, savedApi, savedBot]);

  const services = [
    ...xTroubleOf(readers.tried, reads),
    ...troubleOf("provider", PROVIDER_FAILURES, digests),
    ...(days === null ? [] : [{ service: "x-credit", days } as const]),
  ];

  return {
    ...waitingPageOf(links),
    total: waiting?.total ?? 0,
    triesAgain: (waiting?.triedAgain ?? 0) > 0,
    services,
    notices: await noticesOf(ports, readers, rows, services, now),
  };
}
