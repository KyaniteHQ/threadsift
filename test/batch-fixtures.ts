import { z } from "zod";

import { BatchResponseSchema } from "../src/core/contract/batch-wire.ts";
import type { Answer, Instance } from "./instance.ts";

const ItemRowSchema = z.object({ id: z.number(), url: z.string() });

export const outcomesOf = ({ body }: Answer) =>
  BatchResponseSchema.parse(JSON.parse(body)).results.map(({ outcome }) => outcome);

export const storedItems = (instance: Instance, after = 0) =>
  instance.database.rows(
    ItemRowSchema,
    "select id, normalized_url as url from items where id > ? order by id",
    after,
  );
