import { z } from "zod";

import type { Instance } from "./instance.ts";

export const pinRows = (instance: Instance) =>
  instance.database.rows(
    z.object({
      id: z.number(),
      reason: z.string(),
      low_item_id: z.number(),
      high_item_id: z.number(),
      low_digest: z.number(),
      high_digest: z.number(),
    }),
    "select id, reason, low_item_id, high_item_id, low_digest, high_digest from disagreement_pins order by id",
  );

const TopicDisagreementsSchema = z.object({
  disagreements: z.array(
    z.object({
      id: z.number(),
      reason: z.string(),
      items: z.array(z.object({ id: z.number(), title: z.string() })),
    }),
  ),
});

export async function topicDisagreements(instance: Instance, key: string) {
  const answer = await instance.send("GET", `/api/topics/${key}`);

  return TopicDisagreementsSchema.parse(JSON.parse(answer.body)).disagreements;
}

export const acceptStatus = async (instance: Instance, id: number) => {
  const answer = await instance.send("POST", `/api/proposals/${String(id)}/accept`);

  return [answer.status, JSON.parse(answer.body)] as const;
};

export const digestTokenStatements = (itemId: number, token: number): ReadonlyArray<string> => [
  `update digests set id = ${String(token)} where item_id = ${String(itemId)}`,
];

export function replaceDigestToken(instance: Instance, itemId: number, token: number): void {
  for (const statement of digestTokenStatements(itemId, token)) instance.database.exec(statement);
}
