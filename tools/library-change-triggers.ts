import { libraryChangeTriggers } from "../src/core/kernel/library-change-triggers.ts";

const tables = process.argv.slice(2);
const triggers = tables.length === 0 ? libraryChangeTriggers() : libraryChangeTriggers(tables);

process.stdout.write(
  `${triggers.map(({ sql }) => `${sql};`).join("--> statement-breakpoint\n")}\n`,
);
