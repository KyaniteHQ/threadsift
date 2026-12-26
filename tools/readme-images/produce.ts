import type { Resources } from "../sample-instance/resources.ts";
import { launchRig } from "../sample-instance/rig.ts";
import { seeded } from "../sample-instance/seeded.ts";
import { renderAll } from "./render.ts";
import type { Folders } from "./render.ts";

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
