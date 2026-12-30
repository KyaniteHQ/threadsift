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
import type { Database } from "../kernel/database.ts";
import { providerSet } from "../kernel/provider-saved.ts";
import { items } from "../schema/schema.ts";
import { waitingRead } from "../waiting-links/waiting-rows.ts";

type Counted = ReadonlyArray<Readonly<{ cause: string | null; waiting: number }>>;

function troubleOf<const Service extends string, const Cause extends string>(
  service: Service,
  causes: ReadonlyArray<Cause>,
  counted: Counted,
) {
  const known = counted.flatMap(({ cause, waiting }) => {
    const found = causes.find((each) => each === cause);

    return found === undefined ? [] : [{ cause: found, waiting }];
  });
  const [most] = known;

  return most === undefined
    ? []
    : [
        {
          service,
          cause: most.cause,
          waiting: known.reduce((sum, { waiting }) => sum + waiting, 0),
        },
      ];
}

export async function whatWaits(db: Database, now: number): Promise<WaitingLinks> {
  const [links, reads, digests, [credit]] = await db.batch([
    waitingRead(db),
    xReadsWaiting(db),
    db
      .select({ cause: items.digestMarker, waiting: count() })
      .from(items)
      .where(and(owedByProvider(), providerSet()))
      .groupBy(items.digestMarker)
      .orderBy(desc(count())),
    xCreditRead(db, now),
  ] as const);
  const days = creditDaysLeft(credit);

  return {
    links,
    services: [
      ...troubleOf("grok-bot", X_READER_FAILURES["grok-bot"], reads),
      ...troubleOf("x-api", X_READER_FAILURES["x-api"], reads),
      ...troubleOf("provider", PROVIDER_FAILURES, digests),
      ...(days === null ? [] : [{ service: "x-credit", days } as const]),
    ],
  };
}
