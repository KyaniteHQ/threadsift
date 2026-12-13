import { DatabaseSync } from "node:sqlite";
import type { TestContext } from "node:test";

import { drizzle } from "drizzle-orm/sqlite-proxy";

import { RESTORE_UNIT_DEADLINE_MS } from "../src/core/contract/restore-contract.ts";
import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { proxyTo } from "../src/targets/node/database.ts";
import type { Instance } from "./instance.ts";

const RESTORE_BY_ID = /^select .* from "restores" where "restores"\."id" = \?$/u;

const DEADLINE_MARGIN_MS = 500;

type DeadlineWatch = "off" | "start" | "read" | "after";

export function heldOwnershipRead(t: TestContext, instance: Instance) {
  const sqlite = new DatabaseSync(instance.databaseFile);
  const forward = proxyTo(sqlite);
  const seen = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const pastDeadline: Array<string> = [];
  const elapsed = performance.now.bind(performance);
  let armed = false;
  let watch: DeadlineWatch = "off";
  let offset = 0;
  let pinned: number | null = null;
  let offsetBeforeDeadline: number | null = null;
  const clock = () => pinned ?? elapsed() + offset;

  const watched = () => {
    if (watch === "start") {
      pinned = clock() + RESTORE_UNIT_DEADLINE_MS - DEADLINE_MARGIN_MS;
      watch = "read";
    } else if (watch === "read") {
      offset = clock() + 2 * DEADLINE_MARGIN_MS - elapsed();
      pinned = null;
      watch = "after";
    } else {
      watch = "off";
    }
  };

  const held = drizzle(async (query, params, method) => {
    const rows = await forward(query, params, method);

    if (!RESTORE_BY_ID.test(query)) return rows;

    if (armed) {
      armed = false;
      seen.resolve();
      await release.promise;
    } else if (watch !== "off") {
      watched();
    }

    return rows;
  });
  const { db, files } = instance.core;
  const select = db.select.bind(db);
  const put = files.put.bind(files);
  const remove = files.delete.bind(files);

  t.mock.method(performance, "now", clock);
  t.mock.method(db, "select", (...args: Parameters<typeof select>) =>
    armed || watch !== "off" ? held.select(...args) : select(...args),
  );
  t.mock.method(files, "put", async (...args: Parameters<typeof put>) => {
    if (watch === "after") pastDeadline.push(`put ${args[0]}`);

    await put(...args);
  });
  t.mock.method(files, "delete", async (...args: Parameters<typeof remove>) => {
    if (watch === "after") pastDeadline.push(...args[0].map((key) => `delete ${key}`));

    await remove(...args);
  });
  t.after(() => {
    sqlite.close();
  });

  return {
    seen: seen.promise,
    arm: () => {
      armed = true;
      offset += MINUTE_MS;
    },
    release: () => {
      offset = offsetBeforeDeadline ?? offset;
      release.resolve();
    },
    watchDeadline: () => {
      offsetBeforeDeadline = offset;
      watch = "start";
    },
    deadline: () => ({ watch, pastDeadline: [...pastDeadline] }),
  };
}
