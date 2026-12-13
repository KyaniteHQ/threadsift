import { DatabaseSync } from "node:sqlite";
import type { TestContext } from "node:test";

import { drizzle } from "drizzle-orm/sqlite-proxy";

import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { proxyTo } from "../src/targets/node/database.ts";
import type { Instance } from "./instance.ts";

const RESTORE_BY_ID = /^select .* from "restores" where "restores"\."id" = \?$/u;

export function heldOwnershipRead(t: TestContext, instance: Instance) {
  const sqlite = new DatabaseSync(instance.databaseFile);
  const forward = proxyTo(sqlite);
  const seen = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let armed = false;
  let offset = 0;

  const held = drizzle(async (query, params, method) => {
    const rows = await forward(query, params, method);

    if (armed && RESTORE_BY_ID.test(query)) {
      armed = false;
      seen.resolve();
      await release.promise;
    }

    return rows;
  });
  const { db } = instance.core;
  const select = db.select.bind(db);
  const elapsed = performance.now.bind(performance);

  t.mock.method(performance, "now", () => elapsed() + offset);
  t.mock.method(db, "select", (...args: Parameters<typeof select>) =>
    armed ? held.select(...args) : select(...args),
  );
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
      release.resolve();
    },
  };
}
