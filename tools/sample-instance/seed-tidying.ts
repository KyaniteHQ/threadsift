import { DatabaseSync } from "node:sqlite";

import type { TidySteps } from "../../src/core/contract/tidying-contract.ts";
import type { Instance } from "./instance.ts";

const DATABASE_WAIT_MS = 5000;

const STEPS: TidySteps = {
  topics: [{ from: ["Home server"], to: "Home servers" }],
  moves: [{ items: [1, 2], topic: "Databases" }],
  tags: [
    { from: ["backup", "back-ups"], to: "backups" },
    { from: ["misc"], to: null },
  ],
};

const NO_STEPS: TidySteps = { topics: [], moves: [], tags: [] };

export function seedTidying({ databaseFile }: Readonly<Instance>): void {
  using database = new DatabaseSync(databaseFile, { timeout: DATABASE_WAIT_MS });

  database
    .prepare("insert into tidyings (id, at, caller, steps) values (1, ?, null, ?), (2, ?, ?, ?)")
    .run(Date.now(), JSON.stringify(STEPS), Date.now(), "Claude Code", JSON.stringify(NO_STEPS));
  database.exec(
    "insert into tidied_items (tidying_id, item_id, digest_id, topic_id, tag_ids) select tidyings.id, items.id, digests.id, topic_id, (select json_group_array(tag_id order by item_tags.rowid) from item_tags where item_id = items.id) from tidyings, items join digests on digests.item_id = items.id where tidyings.id = 1 or items.id <= 3",
  );
}
