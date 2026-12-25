import { itemRevisionTriggers } from "../src/features/archive/core/item-revision-triggers.ts";
import { libraryChangeTriggers } from "../src/features/archive/core/library-change-triggers.ts";

const tables = process.argv.slice(2);
const triggers =
  tables.length === 0
    ? [...libraryChangeTriggers(), ...itemRevisionTriggers()]
    : [...libraryChangeTriggers(tables), ...itemRevisionTriggers(tables)];

process.stdout.write(
  `${triggers.map(({ sql }) => `${sql};`).join("--> statement-breakpoint\n")}\n`,
);
