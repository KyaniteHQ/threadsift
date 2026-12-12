import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const [file, migration, stop, ledgerName] = process.argv.slice(2);

if (file === undefined || migration === undefined || stop === undefined) {
  throw new Error(
    "Usage: upgrade-rehearsal-child.ts <database> <migration> <statements> [ledger name]",
  );
}

const statements = readFileSync(migration, "utf8")
  .split("--> statement-breakpoint")
  .slice(0, Number(stop));
const sqlite = new DatabaseSync(file, { timeout: 5000 });

sqlite.exec("BEGIN");

for (const statement of statements) {
  sqlite.exec(statement);
}

if (ledgerName !== undefined) {
  sqlite.prepare("INSERT INTO d1_migrations (name) VALUES (?)").run(ledgerName);
}

const ledger = sqlite
  .prepare("SELECT name FROM d1_migrations ORDER BY id")
  .all()
  .map((row) => String(row["name"]));

process.stdout.write(`${JSON.stringify(ledger)}\n`);
process.kill(process.pid, "SIGKILL");
