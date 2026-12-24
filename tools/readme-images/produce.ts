import { renderAll } from "./render.ts";
import type { Folders } from "./render.ts";
import type { Resources } from "./resources.ts";
import { launchRig } from "./rig.ts";
import { seeded } from "./seeded.ts";

export async function produce(
  root: string,
  scratch: string,
  out: Folders,
  held: Resources,
): Promise<void> {
  const { rig } = held.own(await launchRig(scratch), "browser", (launched) => launched.close());
  const { instance, ids } = await seeded(root, rig, held);

  await renderAll(rig, instance, ids, out);
}
