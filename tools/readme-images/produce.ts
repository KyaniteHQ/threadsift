import { renderAll } from "./render.ts";
import type { Resources } from "./resources.ts";
import { seeded } from "./seeded.ts";

export async function produce(
  root: string,
  scratch: string,
  out: string,
  held: Resources,
): Promise<void> {
  const { instance, rig, ids } = await seeded(root, scratch, held);

  await renderAll(rig, instance, ids, out);
}
