import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { X_READER_API } from "../../../core/contract/x-api-contract.ts";
import type { XReadNote } from "../../../core/contract/x-read-note.ts";
import { X_READER_BOT } from "../../../core/contract/x-settings-contract.ts";
import type { XReaderChoice, XBotState } from "../../../core/contract/x-settings-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { grokBotSettings, xApiSettings, xSettings } from "../../../core/schema/schema.ts";
import { loadXApi } from "./x-api-token.ts";
import type { XApiAuth, XApiSaved } from "./x-api-token.ts";
import { hasOpenIntakeTask } from "./x-intake-state.ts";
import { autoReaderOf, chosenXReader, xBotState } from "./x-settings.ts";

type ReaderPorts = Pick<Ports, "db" | "secrets">;

type OtherRoute =
  | { readonly kind: typeof X_READER_BOT }
  | { readonly kind: "none"; readonly note: XReadNote | null };

export type XRoute =
  | OtherRoute
  | {
      readonly kind: typeof X_READER_API;
      readonly token: string;
      readonly limits: XApiSaved["limits"];
      readonly changed: Readonly<SQL>;
    };

const BOT: OtherRoute = { kind: X_READER_BOT };

const NOTE_OF_API_STATE = {
  none: "api-not-set-up",
  unreadable: "api-key-unopened",
} as const satisfies Readonly<Record<Exclude<XApiAuth["kind"], "token">, XReadNote>>;

const NOTE_OF_BOT_STATE = {
  "not-configured": "bot-not-set-up",
  "secret-missing": "bot-key-unopened",
  unreadable: "bot-key-unopened",
  refused: "bot-address-refused",
} as const satisfies Readonly<Record<Exclude<XBotState, "ready">, XReadNote>>;

interface Readers {
  readonly bot: XBotState;
  readonly api: XApiSaved;
  readonly changed: Readonly<SQL>;
}

const READER_SETTINGS = sql<string>`json_array((select ${xSettings.reader} from ${xSettings}), (select json_array(${xApiSettings.sealedToken}, ${xApiSettings.itemLimitMicros}, ${xApiSettings.dayLimitMicros}) from ${xApiSettings}), (select json_array(${grokBotSettings.sealedKey}, ${grokBotSettings.updatedAt}) from ${grokBotSettings}))`;

async function changedSinceNow({ db }: Readonly<Pick<ReaderPorts, "db">>): Promise<SQL> {
  const [seen] = await db.select({ settings: READER_SETTINGS }).from(sql`(select 1)`);

  return sql`${READER_SETTINGS} is not ${seen?.settings ?? null}`;
}

function apiRoute({ api: { auth, limits }, changed }: Readonly<Omit<Readers, "bot">>): XRoute {
  return auth.kind === "token"
    ? { kind: X_READER_API, token: auth.token, limits, changed }
    : { kind: "none", note: NOTE_OF_API_STATE[auth.kind] };
}

function noReader({ bot, api, changed }: Readonly<Readers>): XRoute {
  if (api.auth.kind === "unreadable") return apiRoute({ api, changed });

  const lost = bot === "secret-missing" || bot === "unreadable";

  return { kind: "none", note: lost ? NOTE_OF_BOT_STATE[bot] : null };
}

function autoRoute(readers: Readonly<Readers>): XRoute {
  switch (autoReaderOf({ bot: readers.bot, apiSaved: readers.api.auth.kind === "token" }).reader) {
    case X_READER_BOT:
      return BOT;
    case X_READER_API:
      return apiRoute(readers);
    case null:
      return noReader(readers);
    default:
      throw new Error("unknown auto reader");
  }
}

function routeOf(choice: XReaderChoice, readers: Readonly<Readers>): XRoute {
  const { bot } = readers;

  switch (choice) {
    case "auto":
      return autoRoute(readers);
    case X_READER_BOT:
      return bot === "ready" ? BOT : { kind: "none", note: NOTE_OF_BOT_STATE[bot] };
    case X_READER_API:
      return apiRoute(readers);
    default:
      return choice satisfies never;
  }
}

export async function xRouteOf(
  ports: Readonly<ReaderPorts>,
  job: Readonly<{ id: number }>,
): Promise<XRoute> {
  if (await hasOpenIntakeTask(ports.db, job.id)) return BOT;

  const changed = await changedSinceNow(ports);
  const [choice, bot, api] = await Promise.all([
    chosenXReader(ports),
    xBotState(ports),
    loadXApi(ports),
  ]);

  return routeOf(choice, { bot, api, changed });
}
