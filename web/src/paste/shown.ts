import type { Dispatch, SetStateAction } from "react";

import type { NoticeKey } from "../base/text.ts";
import type { ItemChange, SaveTarget } from "../store/api.ts";
import type { Ending, Progress } from "./batch-run.ts";

export type Origin = "field" | "queue" | "card";

export type Shown = Readonly<{ seq: number }> &
  (
    | {
        readonly kind: "notice";
        readonly key: NoticeKey;
        readonly origin: Origin;
        readonly target: SaveTarget;
        readonly at: number | null;
      }
    | {
        readonly kind: "item";
        readonly itemId: number;
        readonly change: ItemChange;
        readonly url: string;
      }
    | {
        readonly kind: "many";
        readonly key: string;
        readonly links: ReadonlyArray<string>;
        readonly progress: Progress;
        readonly ending: Ending | "stopping" | null;
      }
  );

export function isRunning(shown: Shown | null): boolean {
  return shown?.kind === "many" && (shown.ending === null || shown.ending === "stopping");
}

export type SetShown = Dispatch<SetStateAction<Shown | null>>;
