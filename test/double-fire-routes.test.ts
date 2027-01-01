import { expect, it } from "vitest";

import { fireAll, onTheStage } from "./double-fire/firing.ts";
import { JOBS } from "./double-fire/jobs.ts";
import { ROUTES } from "./double-fire/routes.ts";
import { World } from "./double-fire/world.ts";

onTheStage();

it("has a scenario for every write route of the app", async () => {
  const world = await World.start("container");

  try {
    const covered = new Set([...ROUTES, ...JOBS].map(({ covers }) => covers));

    expect(world.writeRoutes().filter((route) => !covered.has(route))).toEqual([]);
  } finally {
    world.close();
  }
});

fireAll(ROUTES, "test/double-fire-routes.test.ts");
