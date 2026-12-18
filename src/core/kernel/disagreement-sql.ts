import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import { storedDigestIs } from "./digest-stored.ts";
import { items, pins } from "./schema.ts";

export function currentDisagreementPin(): SQL {
  return sql`${pins.kind} = 'items-disagree' and ${storedDigestIs(pins.fromItemId, pins.fromDigest)} and ${storedDigestIs(pins.intoItemId, pins.intoDigest)}`;
}

export function disagreementInTopic(topicId: number | Readonly<SQLWrapper>) {
  return sql`${currentDisagreementPin()} and (select count(*) from ${items} where ${items.id} in (${pins.fromItemId}, ${pins.intoItemId}) and ${items.topicId} = ${topicId}) = 2`;
}
