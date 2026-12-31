import type { Dispatch, SetStateAction } from "react";

import type { NoticeKey } from "../base/text.ts";
import type { SaveTarget } from "../store/api.ts";
import type { Ending, Progress } from "./batch-run.ts";

export type Origin = "field" | "queue";

export type Shown =
  | {
      readonly kind: "notice";
      readonly key: NoticeKey;
      readonly origin: Origin;
      readonly target: SaveTarget;
    }
  | {
      readonly kind: "many";
      readonly links: ReadonlyArray<string>;
      readonly progress: Progress;
      readonly ending: Ending | "stopping" | null;
    };

export function isWaiting(key: NoticeKey): boolean {
  return key === "gone" || key === "waiting";
}

export function isRunning(shown: Shown | null): boolean {
  return shown?.kind === "many" && (shown.ending === null || shown.ending === "stopping");
}

export type SetShown = Dispatch<SetStateAction<Shown | null>>;
