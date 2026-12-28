import { getTableConfig } from "drizzle-orm/sqlite-core";

import type { ChangeTrigger, RowAlias, RowEvent } from "../../../core/schema/change-trigger.ts";
import { items } from "../../../core/schema/item-tables.ts";

const ITEMS = "items";

const READING_COLUMNS: ReadonlySet<string> = new Set([
  "reading_progress",
  "read_to_end",
  "resurfaced_on",
]);

const LINKED_COLUMNS: ReadonlyArray<string> = ["title", "source", "generation"];

const ROWS = {
  insert: ["NEW"],
  update: ["OLD", "NEW"],
  delete: ["OLD"],
} as const satisfies Readonly<Record<RowEvent, ReadonlyArray<RowAlias>>>;

interface Part {
  readonly table: string;
  readonly events: ReadonlyArray<RowEvent>;
  readonly linked: boolean;
}

const EVERY_EVENT: ReadonlyArray<RowEvent> = ["insert", "update", "delete"];

const PARTS: ReadonlyArray<Part> = [
  { table: "highlights", events: EVERY_EVENT, linked: false },
  { table: "notes", events: EVERY_EVENT, linked: false },
  { table: "digests", events: EVERY_EVENT, linked: true },
  { table: "item_tags", events: EVERY_EVENT, linked: false },
  { table: "related_items", events: EVERY_EVENT, linked: false },
  { table: "threads", events: EVERY_EVENT, linked: false },
  { table: "thread_comments", events: ["delete"], linked: false },
  { table: "media", events: EVERY_EVENT, linked: false },
  { table: "github_repos", events: EVERY_EVENT, linked: false },
];

const RAISED = "UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id`";

function cells(rows: ReadonlyArray<RowAlias>, column: string): string {
  return rows.map((row) => `${row}.\`${column}\``).join(", ");
}

function own(rows: ReadonlyArray<RowAlias>, column: string): string {
  return `${RAISED} IN (${cells(rows, column)})`;
}

function linking(rows: ReadonlyArray<RowAlias>, column: string): string {
  return `${RAISED} IN (SELECT \`item_id\` FROM \`related_items\` WHERE \`related_id\` IN (${cells(rows, column)}))`;
}

function listed(columns: ReadonlyArray<string>): string {
  return columns.map((column) => `\`${column}\``).join(", ");
}

function trigger(
  {
    table,
    name,
    fired,
    when,
  }: Readonly<Pick<ChangeTrigger, "table" | "name"> & { fired: string; when?: string }>,
  statements: ReadonlyArray<string>,
): ChangeTrigger {
  return {
    name,
    table,
    sql: `CREATE TRIGGER \`${name}\` AFTER ${fired} ON \`${table}\`${when === undefined ? "" : ` WHEN ${when}`} BEGIN\n${statements.map((statement) => `\t${statement};`).join("\n")}\nEND`,
  };
}

function partTriggers({ table, events, linked }: Readonly<Part>): ReadonlyArray<ChangeTrigger> {
  return events.map((event) =>
    trigger({ table, name: `item_revisions_${table}_${event}`, fired: event.toUpperCase() }, [
      own(ROWS[event], "item_id"),
      ...(linked ? [linking(ROWS[event], "item_id")] : []),
    ]),
  );
}

function itemTriggers(): ReadonlyArray<ChangeTrigger> {
  const shown = getTableConfig(items)
    .columns.map(({ name }) => name)
    .filter((name) => !READING_COLUMNS.has(name));
  const moved = LINKED_COLUMNS.map((column) => `OLD.\`${column}\` IS NOT NEW.\`${column}\``);

  return [
    trigger({ table: ITEMS, name: "item_revisions_items_insert", fired: "INSERT" }, [
      "INSERT INTO `item_revisions` (`item_id`) VALUES (NEW.`id`)",
    ]),
    trigger(
      { table: ITEMS, name: "item_revisions_items_update", fired: `UPDATE OF ${listed(shown)}` },
      [own(ROWS.update, "id")],
    ),
    trigger(
      {
        table: ITEMS,
        name: "item_revisions_items_linked",
        fired: `UPDATE OF ${listed(LINKED_COLUMNS)}`,
        when: moved.join(" OR "),
      },
      [linking(ROWS.insert, "id")],
    ),
  ];
}

export function itemRevisionTriggers(tables?: ReadonlyArray<string>): ReadonlyArray<ChangeTrigger> {
  const triggers = [...itemTriggers(), ...PARTS.flatMap((part) => partTriggers(part))];

  if (tables === undefined) return triggers;

  const wanted = new Set(tables);

  return triggers.filter(({ table }) => wanted.has(table));
}
