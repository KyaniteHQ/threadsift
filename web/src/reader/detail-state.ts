import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";

export type Copy = "current" | "earlier" | "rereading";

export type DetailState =
  | { readonly status: "loading" }
  | { readonly status: "failed" }
  | {
      readonly status: "ready";
      readonly detail: ItemDetail;
      readonly copy: Copy;
      readonly answered: ItemDetail;
    };
