import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { z } from "zod";

import { DigestIdSchema } from "../../../core/contract/digest-schema.ts";
import { BuiltFromSchema } from "../../../core/contract/topic-overview-contract.ts";
import { aiTasks } from "../../../core/schema/schema.ts";

const IdSchema = z.number().int().positive();

export const ContextSchema = z
  .object({
    topicId: IdSchema,
    revision: z.number().int().min(0),
    builtFrom: BuiltFromSchema,
    included: z.array(z.object({ id: IdSchema, digest: DigestIdSchema }).readonly()).readonly(),
    removed: z.array(IdSchema).readonly(),
    removedTotal: z.number().int().min(0),
    citable: z.array(IdSchema).readonly(),
    mustChange: z.boolean(),
    current: z.string().nullable(),
  })
  .readonly();

export type OverviewContext = z.output<typeof ContextSchema>;

export function overviewContextField(key: keyof OverviewContext): SQL {
  return sql`json_extract(${aiTasks.context}, ${sql.raw(`'$.${key}'`)})`;
}
