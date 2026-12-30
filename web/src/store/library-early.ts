import type { ItemSort } from "../../../src/core/contract/item-contract.ts";
import { LIBRARY_PATH, filtersAt, pathOf } from "../base/address.ts";
import { askEarly } from "../base/calls.ts";
import { listQueryOf } from "../base/filters.ts";
import { listPath } from "./api.ts";
import { WAITING_LINKS_PATH } from "./waiting-api.ts";

export function askLibraryEarly(database: string, address: string, sort: ItemSort): void {
  if (pathOf(address) !== LIBRARY_PATH) return;

  askEarly(database, listPath(listQueryOf(filtersAt(address), sort)));
  askEarly(database, WAITING_LINKS_PATH);
}
