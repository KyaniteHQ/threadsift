import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import { disagreementPins, items } from "../schema/schema.ts";
import { storedDigestIs } from "./digest-stored.ts";

export function currentDisagreementPin(): SQL {
  return sql`${storedDigestIs(disagreementPins.lowItemId, disagreementPins.lowDigest)} and ${storedDigestIs(disagreementPins.highItemId, disagreementPins.highDigest)}`;
}

export function disagreementInTopic(topicId: number | Readonly<SQLWrapper>) {
  return sql`${currentDisagreementPin()} and (select count(*) from ${items} where ${items.id} in (${disagreementPins.lowItemId}, ${disagreementPins.highItemId}) and ${items.topicId} = ${topicId}) = 2`;
}
