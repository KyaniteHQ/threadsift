import { type SQL, type SQLWrapper, sql } from "drizzle-orm";

import { providerMayRead } from "../../../core/kernel/digest-source.ts";
import { jobOpen } from "../../../core/kernel/job-tables.ts";
import { digests, items, jobs, topicPages, topics } from "../../../core/kernel/schema.ts";

type TopicRef = number | Readonly<SQLWrapper>;

export function overviewOwner(topicId: TopicRef, eligible: SQL = sql`1`): SQL {
  return sql`(select min(member.id) from ${items} as member where member.topic_id = ${topicId} and ${eligible})`;
}

function builtFrom(topicId: TopicRef) {
  return sql`json_each(coalesce((select ${topicPages.builtFrom} from ${topicPages} where ${topicPages.topicId} = ${topicId}), '[]'))`;
}

export function hasBuiltItem(topicId: TopicRef, itemId: number): SQL {
  return sql`exists (select 1 from ${builtFrom(topicId)} as built where json_extract(built.value, '$.item') = ${itemId})`;
}

export function notBuiltFrom(
  topicId: TopicRef,
  itemId: Readonly<SQLWrapper>,
  digestId: Readonly<SQLWrapper>,
): SQL {
  return sql`not exists (select 1 from ${builtFrom(topicId)} as built where json_extract(built.value, '$.item') = ${itemId} and json_extract(built.value, '$.digest') = ${digestId})`;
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
    included: readonly Readonly<{ id: number; digest: number }>[];
    removed: readonly number[];
    removedTotal: number;
  }>,
): SQL {
  const wanted = JSON.stringify(included.map(({ id, digest }) => ({ item: id, digest })));

  const revised = sql`coalesce((select ${topicPages.revision} from ${topicPages} where ${topicPages.topicId} = ${topicId}), 0) = ${revision}`;

  const includedHold = sql`(select count(*) from json_each(${wanted}) as wanted join ${items} as member on member.id = json_extract(wanted.value, '$.item') and member.topic_id = ${topicId} join ${digests} as kept on kept.item_id = member.id and kept.task_id = json_extract(wanted.value, '$.digest')) = ${included.length}`;

  const removedStay = sql`not exists (select 1 from json_each(${JSON.stringify(removed)}) as gone join ${items} as member on member.id = gone.value where member.topic_id = ${topicId})`;

  const removedCount = sql`(select count(*) from (${removedItemIds(topicId)})) = ${removedTotal}`;

  return sql`exists (select 1 from ${topics} where ${topics.id} = ${topicId}) and ${revised} and ${includedHold} and ${removedStay} and ${removedCount}`;
}

function uncoveredFrom(topicId: TopicRef): SQL {
  return sql`from ${items} as member join ${digests} as kept on kept.item_id = member.id where member.topic_id = ${topicId} and ${notBuiltFrom(topicId, sql`member.id`, sql`kept.task_id`)} and ${providerMayRead(sql`member.id`)}`;
}

export function hasUncovered(topicId: TopicRef): SQL {
  return sql`exists (select 1 ${uncoveredFrom(topicId)})`;
}

export function uncoveredCount(topicId: TopicRef): SQL {
  return sql`(select count(*) ${uncoveredFrom(topicId)})`;
}

export function digestedCount(topicId: TopicRef): SQL {
  return sql`(select count(*) from ${items} as member join ${digests} as kept on kept.item_id = member.id where member.topic_id = ${topicId} and ${providerMayRead(sql`member.id`)})`;
}

export function openOverviewJob(topicId: TopicRef, excludingOwner?: number): SQL {
  return sql`(select open_overview.id from ${jobs} as open_overview where open_overview.kind = 'topic_overview' and ${jobOpen(sql`open_overview.state`)} and open_overview.topic_id = ${topicId} ${excludingOwner === undefined ? sql`` : sql`and open_overview.item_id <> ${excludingOwner}`} order by open_overview.id limit 1)`;
}

export function hasOpenOverview(topicId: TopicRef): SQL {
  return sql`(${openOverviewJob(topicId)} is not null)`;
}

export function overviewGap(topicId: TopicRef): SQL {
  return sql`${hasUncovered(topicId)} and not ${hasOpenOverview(topicId)}`;
}

export function coverageGaps(topicId: number): SQL {
  return sql`(${hasUncovered(topicId)} or exists (${removedItemIds(topicId)}))`;
}
