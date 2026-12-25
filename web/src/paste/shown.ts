import type { NoticeKey } from "../base/text.ts";
import type { ItemChange, SaveTarget } from "../store/api.ts";

export type Origin = "field" | "queue" | "card";

export type Shown = Readonly<{ seq: number; url: string }> &
  (
    | {
        readonly kind: "notice";
        readonly key: NoticeKey;
        readonly origin: Origin;
        readonly target: SaveTarget;
      }
    | { readonly kind: "item"; readonly itemId: number; readonly change: ItemChange }
  );
