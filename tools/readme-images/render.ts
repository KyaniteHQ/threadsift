import { join } from "node:path";

import type { Instance } from "../sample-instance/instance.ts";
import type { Rig } from "../sample-instance/rig.ts";
import type { Ids } from "../sample-instance/seed-types.ts";
import { sequence } from "../sample-instance/sequence.ts";
import { capture } from "./capture.ts";
import { frame } from "./frame.ts";
import { shrink } from "./shrink.ts";
import { PAGE_SHOTS, PHONE_SHOTS, STYLE_SHOTS } from "./views.ts";
import type { Shot } from "./views.ts";

const STYLES_FRAME = { columns: 2, width: 640 } as const;

export interface Folders {
  readonly assets: string;
  readonly stylePictures: string;
}

export async function renderAll(
  rig: Readonly<Rig>,
  instance: Readonly<Instance>,
  ids: Ids,
  { assets, stylePictures }: Folders,
): Promise<void> {
  const raw = ({ name }: Shot) => join(rig.scratch, `${name}.png`);

  await sequence([...PAGE_SHOTS, ...STYLE_SHOTS, ...PHONE_SHOTS], (shot) =>
    capture(rig, instance, ids, shot, raw(shot)),
  );
  await sequence(PAGE_SHOTS, (shot) =>
    frame(rig, { raws: [raw(shot)], theme: shot.theme }, join(assets, `${shot.name}.webp`)),
  );
  await frame(
    rig,
    { raws: STYLE_SHOTS.map((shot) => raw(shot)), theme: "light", ...STYLES_FRAME },
    join(assets, "styles.webp"),
  );
  await frame(
    rig,
    { raws: PHONE_SHOTS.map((shot) => raw(shot)), theme: "light", columns: PHONE_SHOTS.length },
    join(assets, "phone.webp"),
  );
  for (const shot of STYLE_SHOTS) shrink(raw(shot), join(stylePictures, `${shot.name}.webp`));
}
