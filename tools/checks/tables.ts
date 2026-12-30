import { z } from "zod";

import { textAt } from "../repository.ts";

const Names = z.array(z.string().min(1));

export const { tableOwners, unnamedTableWrites } = z
  .strictObject({
    tableOwners: z.record(z.string(), Names.min(1)),
    unnamedTableWrites: Names.min(1),
  })
  .parse(JSON.parse(textAt("tools/checks/table-owners.json")));

export function ownsTable(owners: ReadonlyArray<string>, path: string): boolean {
  return owners.some((owner) => (owner.endsWith("/") ? path.startsWith(owner) : path === owner));
}
