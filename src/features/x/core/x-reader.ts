import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { X_READER_API } from "../../../core/contract/x-api-contract.ts";
import type { XReadNote } from "../../../core/contract/x-read-note.ts";
import { X_READER_BOT } from "../../../core/contract/x-settings-contract.ts";
import type { XReaderChoice, XBotState } from "../../../core/contract/x-settings-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { grokBotSettings, xApiSettings, xSettings } from "../../../core/schema/schema.ts";
import { grokBotRead, openedConnection } from "../../ai/core/grok-bot-ready.ts";
import { openedXApi, xApiRead } from "./x-api-token.ts";
import type { XApiAuth, XApiSaved } from "./x-api-token.ts";
import { hasOpenIntakeTask } from "./x-intake-state.ts";
import { autoReaderOf, xBotStateOf, xReaderOf, xReaderRead } from "./x-settings.ts";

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

const NO_READER: OtherRoute = { kind: "none", note: null };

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

function apiRoute({ api: { auth, limits }, changed }: Readonly<Omit<Readers, "bot">>): XRoute {
  return auth.kind === "token"
    ? { kind: X_READER_API, token: auth.token, limits, changed }
    : { kind: "none", note: NOTE_OF_API_STATE[auth.kind] };
}

function autoRoute(readers: Readonly<Readers>): XRoute {
  switch (autoReaderOf({ bot: readers.bot, apiSaved: readers.api.auth.kind === "token" }).reader) {
    case X_READER_BOT:
      return BOT;
    case X_READER_API:
      return apiRoute(readers);
    case null:
      return NO_READER;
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
  { db, secrets }: Readonly<ReaderPorts>,
  job: Readonly<{ id: number }>,
): Promise<XRoute> {
  if (await hasOpenIntakeTask(db, job.id)) return BOT;

  const [[seen], [chosen], [botRow], [apiRow]] = await db.batch([
    db.select({ settings: READER_SETTINGS }).from(sql`(select 1)`),
    xReaderRead(db),
    grokBotRead(db),
    xApiRead(db),
  ]);
  const [bot, api] = await Promise.all([
    openedConnection(secrets, botRow),
    openedXApi(secrets, apiRow),
  ]);

  return routeOf(xReaderOf(chosen), {
    bot: xBotStateOf(bot),
    api,
    changed: sql`${READER_SETTINGS} is not ${seen?.settings ?? null}`,
  });
}
