import { and, count, desc } from "drizzle-orm";

import {
  creditDaysLeft,
  xCreditRead,
  xReadsWaiting,
} from "../../features/x/core/x-service-trouble.ts";
import { PROVIDER_FAILURES } from "../contract/digest-failure.ts";
import type { WaitingLinks } from "../contract/waiting-contract.ts";
import { X_READER_FAILURES } from "../contract/x-read-note.ts";
import { owedByProvider } from "../digest-state/digest-sweep.ts";
import type { Ports } from "../kernel/ports.ts";
import { providerSet } from "../kernel/provider-saved.ts";
import { items } from "../schema/schema.ts";
import { waitingRead } from "../waiting-links/waiting-rows.ts";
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
  const waiting = known.reduce((sum, row) => sum + row.waiting, 0);

  return known.slice(0, 1).map(({ cause }) => ({ service, cause, waiting }));
}

export async function whatWaits(
  ports: Readonly<Pick<Ports, "config" | "crypto" | "db" | "secrets">>,
  session: string | undefined,
  now: number,
): Promise<WaitingLinks> {
  const { db } = ports;
  const [links, reads, digests, [credit], ...rows] = await db.batch([
    waitingRead(db),
    xReadsWaiting(db),
    db
      .select({ cause: items.digestMarker, waiting: count() })
      .from(items)
      .where(and(owedByProvider(), providerSet()))
      .groupBy(items.digestMarker)
      .orderBy(desc(count())),
    xCreditRead(db, now),
    ...noticeReads(ports, session, now),
  ] as const);
  const days = creditDaysLeft(credit);

  const services = [
    ...troubleOf("grok-bot", X_READER_FAILURES["grok-bot"], reads),
    ...troubleOf("x-api", X_READER_FAILURES["x-api"], reads),
    ...troubleOf("provider", PROVIDER_FAILURES, digests),
    ...(days === null ? [] : [{ service: "x-credit", days } as const]),
  ];

  return { links, services, notices: await noticesOf(ports, rows, services, now) };
}
