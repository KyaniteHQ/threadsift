import { sql } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";

import { settings } from "./ai-settings-tables.ts";
import type { Database } from "./database.ts";
import { githubSettings } from "./github-tables.ts";
import { grokBotSettings } from "./grok-bot-tables.ts";
import { openrouterConnectTransactions } from "./openrouter-tables.ts";
import type { Ports } from "./ports.ts";
import { redditAccount } from "./reddit-account-tables.ts";
import { LEGACY_SEAL_TAG, SEALED_AS, type SealedAs, type Sealer } from "./sealed-secret.ts";
import { vaultSettings } from "./vault-tables.ts";
import { xApiSettings } from "./x-api-tables.ts";

interface Place {
  readonly purpose: SealedAs;
  readonly table: SQLiteTable;
  readonly column: SQLiteColumn;
}

const PLACES: readonly [Place, ...Place[]] = [
  { purpose: SEALED_AS.providerKey, table: settings, column: settings.sealedKey },
  { purpose: SEALED_AS.grokBotKey, table: grokBotSettings, column: grokBotSettings.sealedKey },
  { purpose: SEALED_AS.githubToken, table: githubSettings, column: githubSettings.sealedToken },
  { purpose: SEALED_AS.vaultToken, table: vaultSettings, column: vaultSettings.sealedToken },
  { purpose: SEALED_AS.xApiToken, table: xApiSettings, column: xApiSettings.sealedToken },
  { purpose: SEALED_AS.redditSession, table: redditAccount, column: redditAccount.sealedSession },
  {
    purpose: SEALED_AS.openRouterVerifier,
    table: openrouterConnectTransactions,
    column: openrouterConnectTransactions.sealedVerifier,
  },
];

const UNBOUND = `${LEGACY_SEAL_TAG}.%`;

function unboundIn(db: Database, { table, column }: Readonly<Place>) {
  return db
    .select({ sealed: sql<string>`${column}` })
    .from(table)
    .where(sql`${column} like ${UNBOUND}`);
}

async function resealedValue(
  db: Database,
  secrets: Sealer,
  { purpose, table, column }: Readonly<Place>,
  sealed: string,
): Promise<void> {
  const bound = await secrets.resealed(sealed, purpose);

  if (bound === null) return;

  await db.run(
    sql`update ${table} set ${sql.identifier(column.name)} = ${bound} where ${column} = ${sealed}`,
  );
}

async function resealSecrets({
  db,
  secrets,
}: Readonly<Pick<Ports, "db" | "secrets">>): Promise<void> {
  if (secrets === null) return;

  const [first, ...rest] = PLACES;
  const unbound = await db.batch([
    unboundIn(db, first),
    ...rest.map((place) => unboundIn(db, place)),
  ]);

  await Promise.all(
    unbound.flatMap((rows, at) => {
      const place = PLACES[at];

      return place === undefined
        ? []
        : rows.map(({ sealed }) => resealedValue(db, secrets, place, sealed));
    }),
  );
}

const STARTED = new WeakMap<Database, Promise<void>>();

export function resealedOnce(ports: Readonly<Pick<Ports, "db" | "secrets">>): Promise<void> {
  const known = STARTED.get(ports.db);

  if (known !== undefined) return known;

  const started = resealSecrets(ports).catch((cause: unknown) => {
    STARTED.delete(ports.db);

    throw cause;
  });

  STARTED.set(ports.db, started);

  return started;
}
