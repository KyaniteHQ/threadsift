import { sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

import { settings } from "./ai-settings-tables.ts";
import type { Database } from "./database.ts";
import { githubSettings } from "./github-tables.ts";
import { grokBotSettings } from "./grok-bot-tables.ts";
import { openrouterConnectTransactions } from "./openrouter-tables.ts";
import type { Ports } from "./ports.ts";
import { redditAccount } from "./reddit-account-tables.ts";
import {
  LEGACY_SEAL_TAG,
  SEALED_AS,
  type Binding,
  type DestinationSealed,
  type SealedAs,
  type Sealer,
} from "./sealed-secret.ts";
import { vaultSettings } from "./vault-tables.ts";
import { xApiSettings } from "./x-api-tables.ts";

interface Place {
  readonly column: SQLiteColumn;
  readonly destination: SQLiteColumn | null;
  readonly bindingOf: (destination: string | null) => Binding | null;
}

interface UnboundRow {
  readonly sealed: string;
  readonly destination: string | null;
}

function fixed(purpose: Exclude<SealedAs, DestinationSealed>, column: SQLiteColumn): Place {
  return { column, destination: null, bindingOf: () => [purpose] };
}

function toward(
  purpose: DestinationSealed,
  column: SQLiteColumn,
  destination: SQLiteColumn,
): Place {
  return {
    column,
    destination,
    bindingOf: (address) => (address === null ? null : [purpose, address]),
  };
}

const PLACES: readonly Place[] = [
  toward(SEALED_AS.providerKey, settings.sealedKey, settings.baseUrl),
  toward(SEALED_AS.grokBotKey, grokBotSettings.sealedKey, grokBotSettings.webhookUrl),
  fixed(SEALED_AS.githubToken, githubSettings.sealedToken),
  fixed(SEALED_AS.vaultToken, vaultSettings.sealedToken),
  fixed(SEALED_AS.xApiToken, xApiSettings.sealedToken),
  fixed(SEALED_AS.redditSession, redditAccount.sealedSession),
  fixed(SEALED_AS.openRouterVerifier, openrouterConnectTransactions.sealedVerifier),
];

const UNBOUND = `${LEGACY_SEAL_TAG}.%`;

function unboundIn(db: Database, { column, destination }: Readonly<Place>) {
  return db
    .select({
      sealed: sql<string>`${column}`,
      destination: sql<string | null>`${destination ?? sql`null`}`,
    })
    .from(column.table)
    .where(sql`${column} like ${UNBOUND}`);
}

async function resealedValue(
  db: Database,
  secrets: Sealer,
  place: Readonly<Place>,
  { sealed, destination }: Readonly<UnboundRow>,
): Promise<void> {
  const binding = place.bindingOf(destination);

  if (binding === null) return;

  const bound = await secrets.resealed(sealed, ...binding);

  if (bound === null) return;

  const { column } = place;
  const unmoved =
    place.destination === null ? sql.empty() : sql` and ${place.destination} = ${destination}`;

  await db.run(
    sql`update ${column.table} set ${sql.identifier(column.name)} = ${bound} where ${column} = ${sealed}${unmoved}`,
  );
}

async function resealedPlace(db: Database, secrets: Sealer, place: Readonly<Place>): Promise<void> {
  const rows = await unboundIn(db, place);

  await Promise.all(rows.map((row) => resealedValue(db, secrets, place, row)));
}

async function resealSecrets({
  db,
  secrets,
}: Readonly<Pick<Ports, "db" | "secrets">>): Promise<void> {
  if (secrets === null) return;

  await Promise.all(PLACES.map((place) => resealedPlace(db, secrets, place)));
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
