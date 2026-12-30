import { withCleanup } from "../../src/core/kernel/failure-log.ts";
import { HARD_ITEMS } from "./hard-items.ts";
import { startInstance } from "./instance.ts";
import type { Instance } from "./instance.ts";
import { X_ITEMS } from "./library-x.ts";
import type { Resources } from "./resources.ts";
import { launchRig } from "./rig.ts";
import type { Rig } from "./rig.ts";
import { keepHighlights } from "./seed-highlights.ts";
import type { Ids } from "./seed-types.ts";
import { seedLibrary } from "./seed.ts";
import { startStubProvider } from "./stub-provider.ts";

export interface Seeded {
  readonly instance: Instance;
  readonly ids: Ids;
}

export async function seeded(root: string, rig: Readonly<Rig>, held: Resources): Promise<Seeded> {
  const provider = held.own(
    await startStubProvider([...X_ITEMS, ...HARD_ITEMS]),
    "stub Provider",
    (stub) => stub.stop(),
  );
  const instance = await startInstance(root, rig.scratch, held, provider.address);
  const ids = await seedLibrary(instance);

  await keepHighlights(rig, instance, ids);

  return { instance, ids };
}

export async function seededInstance(
  root: string,
  scratch: string,
  held: Resources,
): Promise<Seeded> {
  const launched = await launchRig(scratch);

  return withCleanup(
    { event: "rig-not-closed", fields: {} },
    () => seeded(root, launched.rig, held),
    () => launched.close(),
  );
}
