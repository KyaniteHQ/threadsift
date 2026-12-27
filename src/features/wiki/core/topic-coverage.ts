import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { DigestId } from "../../../core/contract/digest-schema.ts";
import { jobOpen } from "../../../core/schema/job-tables.ts";
import { digests, items, jobs, topicPages, topics } from "../../../core/schema/schema.ts";

export type TopicRef = number | Readonly<SQLWrapper>;

function builtFrom(topicId: TopicRef) {
  return sql`json_each(coalesce((select ${topicPages.builtFrom} from ${topicPages} where ${topicPages.topicId} = ${topicId}), '[]'))`;
}

function coveredBy(topicId: TopicRef) {
  return sql`json_each(coalesce((select ${topicPages.builtFrom} from ${topicPages} where ${topicPages.topicId} = ${topicId} and ${topicPages.overview} is not null), '[]'))`;
}

export function hasBuiltItem(topicId: TopicRef, itemId: number): SQL {
  return sql`exists (select 1 from ${builtFrom(topicId)} as built where json_extract(built.value, '$.item') = ${itemId})`;
}

export function notBuiltFrom(
  topicId: TopicRef,
  itemId: Readonly<SQLWrapper>,
  digestId: Readonly<SQLWrapper>,
): SQL {
  return sql`((${itemId}, ${digestId}) in (select json_extract(built.value, '$.item'), json_extract(built.value, '$.digest') from ${coveredBy(topicId)} as built)) is not true`;
}

function removedFrom(topicId: TopicRef): SQL {
  return sql`not exists (select 1 from ${items} as member where member.id = json_extract(built.value, '$.item') and member.topic_id = ${topicId})`;
}

export function removedItemIds(topicId: TopicRef): SQL {
  return sql`select json_extract(built.value, '$.item') as id from ${builtFrom(topicId)} as built where ${removedFrom(topicId)}`;
}

export function inputsHold(
  topicId: number,
  {
    revision,
    included,
    removed,
    removedTotal,
  }: Readonly<{
    revision: number;
    included: ReadonlyArray<Readonly<{ id: number; digest: DigestId }>>;
    removed: ReadonlyArray<number>;
    removedTotal: number;
  }>,
): SQL {
  const wanted = JSON.stringify(included.map(({ id, digest }) => ({ item: id, digest })));

  const revised = sql`coalesce((select ${topicPages.revision} from ${topicPages} where ${topicPages.topicId} = ${topicId}), 0) = ${revision}`;

  const includedHold = sql`(select count(*) from json_each(${wanted}) as wanted join ${items} as member on member.id = json_extract(wanted.value, '$.item') and member.topic_id = ${topicId} join ${digests} as kept on kept.item_id = member.id and kept.id = json_extract(wanted.value, '$.digest')) = ${included.length}`;

  const removedStay = sql`not exists (select 1 from json_each(${JSON.stringify(removed)}) as gone join ${items} as member on member.id = gone.value where member.topic_id = ${topicId})`;

  const removedCount = sql`(select count(*) from (${removedItemIds(topicId)})) = ${removedTotal}`;

  return sql`exists (select 1 from ${topics} where ${topics.id} = ${topicId}) and ${revised} and ${includedHold} and ${removedStay} and ${removedCount}`;
}

function uncoveredMembers(topicId: TopicRef): SQL {
  return sql`select member.id as item, kept.id as digest from ${items} as member join ${digests} as kept on kept.item_id = member.id where member.topic_id = ${topicId}
    except select json_extract(built.value, '$.item'), json_extract(built.value, '$.digest') from ${coveredBy(topicId)} as built`;
}

export function hasUncoveredBeside(topicId: TopicRef, itemId: number): SQL {
  return sql`exists (select 1 from (${uncoveredMembers(topicId)}) as uncovered where uncovered.item <> ${itemId})`;
}

export function hasUncovered(topicId: TopicRef): SQL {
  return sql`exists (${uncoveredMembers(topicId)})`;
}

export function uncoveredCount(topicId: TopicRef): SQL {
  return sql`(select count(*) from (${uncoveredMembers(topicId)}))`;
}

export function digestedCount(topicId: TopicRef): SQL {
  return sql`(select count(*) from ${items} as member join ${digests} as kept on kept.item_id = member.id where member.topic_id = ${topicId})`;
}

export function openOverviewJob(topicId: TopicRef): SQL {
  return sql`(select open_overview.id from ${jobs} as open_overview where ${jobOpen(sql`open_overview.state`)} and open_overview.topic_id = ${topicId})`;
}

export function hasOpenOverview(topicId: TopicRef): SQL {
  return sql`(${openOverviewJob(topicId)} is not null)`;
}

export function overviewGap(topicId: TopicRef): SQL {
  return sql`${hasUncovered(topicId)} and not ${hasOpenOverview(topicId)}`;
}

export function coverageGaps(topicId: TopicRef): SQL {
  return sql`(${hasUncovered(topicId)} or exists (${removedItemIds(topicId)}))`;
}
