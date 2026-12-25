import { sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

import { settings } from "../kernel/ai-settings-tables.ts";
import type { Database } from "../kernel/database.ts";
import { githubSettings } from "../kernel/github-tables.ts";
import { grokBotSettings } from "../kernel/grok-bot-tables.ts";
import { openrouterConnectTransactions } from "../kernel/openrouter-tables.ts";
import type { Ports } from "../kernel/ports.ts";
import { redditAccount } from "../kernel/reddit-account-tables.ts";
import { LEGACY_SEAL_TAG, SEALED_AS } from "../kernel/sealed-secret.ts";
import type { Binding, DestinationSealed, SealedAs, Sealer } from "../kernel/sealed-secret.ts";
import { vaultSettings } from "../kernel/vault-tables.ts";
import { xApiSettings } from "../kernel/x-api-tables.ts";

type Place =
  | {
      readonly kind: "fixed";
      readonly purpose: Exclude<SealedAs, DestinationSealed>;
      readonly column: SQLiteColumn;
    }
  | {
      readonly kind: "toward";
      readonly purpose: DestinationSealed;
      readonly column: SQLiteColumn;
      readonly destination: SQLiteColumn;
    };

interface UnboundRow {
  readonly sealed: string;
  readonly destination: string | null;
}

function fixed(purpose: Exclude<SealedAs, DestinationSealed>, column: SQLiteColumn): Place {
  return { kind: "fixed", purpose, column };
}

function toward(
  purpose: DestinationSealed,
  column: SQLiteColumn,
  destination: SQLiteColumn,
): Place {
  return { kind: "toward", purpose, column, destination };
}

function bindingOf(place: Readonly<Place>, address: string | null): Binding | null {
  if (place.kind === "fixed") return [place.purpose];

  return address === null ? null : [place.purpose, address];
}

const PLACES: readonly [Place, ...Array<Place>] = [
  toward(SEALED_AS.providerKey, settings.sealedKey, settings.baseUrl),
  toward(SEALED_AS.grokBotKey, grokBotSettings.sealedKey, grokBotSettings.webhookUrl),
  fixed(SEALED_AS.githubToken, githubSettings.sealedToken),
  fixed(SEALED_AS.vaultToken, vaultSettings.sealedToken),
  fixed(SEALED_AS.xApiToken, xApiSettings.sealedToken),
  fixed(SEALED_AS.redditSession, redditAccount.sealedSession),
  fixed(SEALED_AS.openRouterVerifier, openrouterConnectTransactions.sealedVerifier),
];

const UNBOUND = `${LEGACY_SEAL_TAG}.%`;

function unboundIn(db: Database, place: Readonly<Place>) {
  const { column } = place;

  return db
    .select({
      sealed: sql<string>`${column}`,
      destination: sql<string | null>`${place.kind === "toward" ? place.destination : sql`null`}`,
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
  const binding = bindingOf(place, destination);

  if (binding === null) return;

  const bound = await secrets.resealed(sealed, ...binding);

  if (bound === null) return;

  const { column } = place;
  const unmoved =
    place.kind === "fixed" ? sql.empty() : sql` and ${place.destination} = ${destination}`;

  await db.run(
    sql`update ${column.table} set ${sql.identifier(column.name)} = ${bound} where ${column} = ${sealed}${unmoved}`,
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
    PLACES.flatMap((place, at) => {
      const rows = unbound[at];

      if (rows === undefined) throw new Error("The reseal batch answered for fewer places");

      return rows.map((row) => resealedValue(db, secrets, place, row));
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
