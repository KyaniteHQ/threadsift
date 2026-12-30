import type { Item } from "../../../src/core/contract/item-wire.ts";
import type { Hidden } from "../store/deletions.ts";
import { faceOf } from "./paste-card.ts";
import type { Face } from "./paste-card.ts";
import type { Shown } from "./shown.ts";

const WITHOUT_OPEN = {
  open: "dismiss",
  "open-retry": "retry",
  retry: "retry",
  dismiss: "dismiss",
  stop: "stop",
  none: "none",
} as const satisfies Readonly<Record<Face["actions"], Face["actions"]>>;

function withoutOpen(face: Readonly<Face>): Face {
  return { ...face, actions: WITHOUT_OPEN[face.actions] };
}

interface Known {
  readonly items: ReadonlyArray<Item>;
  readonly hidden: Hidden;
}

export function shownFace(shown: Readonly<Shown> | null, { items, hidden }: Known): Face | null {
  if (shown === null) return null;

  const face = faceOf(shown, items);
  const hiding = shown.kind === "item" ? hidden.get(shown.itemId) : undefined;

  if (face === null || hiding === undefined) return face;

  return hiding === "sending" ? withoutOpen(face) : null;
}
