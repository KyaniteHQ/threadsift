import { and, isNotNull, not, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { items, threadComments, threads } from "../schema/schema.ts";
import { holdsSupplied } from "./supplied-digest.ts";

function eligibleComments(): SQL {
  return sql`exists (select 1 from ${threadComments} where ${threadComments.itemId} = ${items.id} and ${threadComments.generation} = ${items.generation} and ${threadComments.eligible} = 1)`;
}

export function candidateLink(): SQL<string | null> {
  return sql<
    string | null
  >`(select ${threads.linkedUrl} from ${threads} where ${threads.itemId} = ${items.id} and ${threads.generation} = ${items.generation})`;
}

function digestContent() {
  return [isNotNull(items.postText), isNotNull(items.postTextKey), eligibleComments()] as const;
}

function hasCandidateLink() {
  return and(not(holdsSupplied()), isNotNull(candidateLink())) ?? sql`0`;
}

export function hasDigestContent() {
  return or(...digestContent()) ?? sql`0`;
}

export function hasDigestSource() {
  return or(...digestContent(), hasCandidateLink()) ?? sql`0`;
}
