import { z } from "zod";

import { runJob } from "../src/core/compose/jobs.ts";
import { HOUR_MS } from "../src/core/contract/time-units.ts";
import { atClock } from "./clock-fixtures.ts";
import type { Instance } from "./instance.ts";

const JobId = z.object({ id: z.number() });

export async function refreshed(
  instance: Instance,
  id: number,
  address: string,
  network: Instance["core"]["network"] = instance.core.network,
) {
  const later = Date.now() + 2 * HOUR_MS;
  instance.database.exec(
    "insert into jobs (kind, item_id, address, state, attempts, next_attempt_at, stale_requeues) values ('fetch', ?, ?, 'queued', 0, ?, 0)",
    id,
    address,
    later,
  );
  const [job] = instance.database.rows(
    JobId,
    "select max(id) as id from jobs where item_id = ? and kind = 'fetch'",
    id,
  );

  await atClock(
    () => later,
    () => runJob({ ...instance.core, network }, job?.id ?? 0),
  );
  await instance.settledItem(id);

  return instance.detail(id);
}
