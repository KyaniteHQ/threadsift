import { libraryChangeTriggers } from "../../src/features/backup/core/library-change-triggers.ts";
import { itemRevisionTriggers } from "../../src/features/item/core/item-revision-triggers.ts";

const tables = process.argv.slice(2);
const triggers =
  tables.length === 0
    ? [...libraryChangeTriggers(), ...itemRevisionTriggers()]
    : [...libraryChangeTriggers(tables), ...itemRevisionTriggers(tables)];

process.stdout.write(
  `${triggers.map(({ sql }) => `${sql};`).join("--> statement-breakpoint\n")}\n`,
);
