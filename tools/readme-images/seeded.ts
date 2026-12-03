import { keepHighlights } from "./capture.ts";
import { type Instance, startInstance } from "./instance.ts";
import type { Resources } from "./resources.ts";
import { type Rig, launchRig } from "./rig.ts";
import { type Ids, seedLibrary } from "./seed.ts";
import { startStubProvider } from "./stub-provider.ts";

export interface Seeded {
  readonly instance: Instance;
  readonly rig: Rig;
  readonly ids: Ids;
}

export async function seeded(root: string, scratch: string, held: Resources): Promise<Seeded> {
  const provider = held.own(await startStubProvider(), (stub) => stub.stop());
  const instance = await startInstance(root, scratch, held);
  const { rig } = held.own(await launchRig(scratch), (launched) => launched.close());
  const ids = await seedLibrary(rig, instance, provider);

  await keepHighlights(rig, instance, ids);

  return { instance, rig, ids };
}
