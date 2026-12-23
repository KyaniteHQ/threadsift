import type { Context } from "hono";

import { ITEM_CHANGED_CODE, NO_ITEM_CODE } from "../../../core/contract/access-contract.ts";
import { NOT_FOUND } from "../../../core/contract/error-wire.ts";
import {
  ItemChangedSchema,
  ItemResponseSchema,
  NoItemSchema,
} from "../../../core/contract/item-route-wire.ts";
import { itemView } from "../../../http/item-view.ts";
import { jsonBody, libraryChangedResponse, restoringResponse } from "../../../http/openapi.ts";
import type { LibraryPlace } from "../../../http/openapi.ts";
import { libraryChanged, restoring } from "../../../http/refusals.ts";
import { audienceOf } from "../../../http/route-input.ts";
import type { RevisionWrite } from "../core/revision-write.ts";

const NO_ITEM = { error: NOT_FOUND, code: NO_ITEM_CODE } as const;

const ITEM_CHANGED = {
  error:
    "The Item is not as the caller read it. The answer holds the Item and its revision as they are now",
  code: ITEM_CHANGED_CODE,
} as const;

export function revisionWriteResponses({
  saved,
  changed,
  unsaved,
  libraryIn,
}: Readonly<{ saved: string; changed: string; unsaved: string; libraryIn?: LibraryPlace }>) {
  return {
    200: jsonBody(ItemResponseSchema, saved),
    404: jsonBody(
      NoItemSchema,
      `No Item of this library has this id (\`code\` is \`${NO_ITEM_CODE}\`).`,
    ),
    409: jsonBody(
      ItemChangedSchema,
      `${changed} \`code\` is \`${ITEM_CHANGED_CODE}\` and \`item\` is the Item as it is now, with its \`revision\`. Nothing is saved.`,
    ),
    412: libraryChangedResponse(unsaved, libraryIn),
    503: restoringResponse(unsaved),
  };
}

export function answeredRevisionWrite(c: Context, written: Readonly<RevisionWrite>) {
  switch (written.kind) {
    case "saved":
      return c.json({ item: itemView(written.item, audienceOf(c)) }, 200);
    case "item-changed":
      return c.json({ ...ITEM_CHANGED, item: itemView(written.item, audienceOf(c)) }, 409);
    case "no-item":
      return c.json(NO_ITEM, 404);
    case "library-changed":
      return libraryChanged(c);
    case "restoring":
      return restoring(c);
    default: {
      const exhaustive: never = written;

      return exhaustive;
    }
  }
}
