import { eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { X_READER_API } from "../../../core/contract/x-api-contract.ts";
import { X_READER_FAILURES } from "../../../core/contract/x-read-note.ts";
import type { XReadNote } from "../../../core/contract/x-read-note.ts";
import { X_READER_BOT } from "../../../core/contract/x-settings-contract.ts";
import type { XReaderChoice, XBotState } from "../../../core/contract/x-settings-contract.ts";
import type { Database, RowsOf } from "../../../core/kernel/database.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { grokBotSettings, xApiSettings, xSettings } from "../../../core/schema/schema.ts";
import { connectionOf } from "../../ai/core/grok-bot-ready.ts";
import { openedGrokBot } from "../../ai/core/grok-bot-settings.ts";
import type { OpenedGrokBot } from "../../ai/core/grok-bot-settings.ts";
import { loadXApi, xApiAuthOf } from "./x-api-token.ts";
import type { XApiAuth, XApiSaved } from "./x-api-token.ts";
import { hasOpenIntakeTask } from "./x-intake-state.ts";
import { autoReaderOf, chosenXReader, xBotState, xReaderRead } from "./x-settings.ts";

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

interface States {
  readonly bot: XBotState;
  readonly api: XApiAuth["kind"];
}

type StateRoute = OtherRoute | { readonly kind: typeof X_READER_API };

const READER_SETTINGS = sql<string>`json_array((select ${xSettings.reader} from ${xSettings}), (select json_array(${xApiSettings.sealedToken}, ${xApiSettings.itemLimitMicros}, ${xApiSettings.dayLimitMicros}) from ${xApiSettings}), (select json_array(${grokBotSettings.sealedKey}, ${grokBotSettings.updatedAt}) from ${grokBotSettings}))`;

async function changedSinceNow({ db }: Readonly<Pick<ReaderPorts, "db">>): Promise<SQL> {
  const [seen] = await db.select({ settings: READER_SETTINGS }).from(sql`(select 1)`);

  return sql`${READER_SETTINGS} is not ${seen?.settings ?? null}`;
}

function apiRoute(api: States["api"]): StateRoute {
  return api === "token" ? { kind: X_READER_API } : { kind: "none", note: NOTE_OF_API_STATE[api] };
}

function noReader({ bot, api }: States): StateRoute {
  if (api === "unreadable") return apiRoute(api);

  const lost = bot === "secret-missing" || bot === "unreadable";

  return { kind: "none", note: lost ? NOTE_OF_BOT_STATE[bot] : null };
}

function autoRoute(states: States): StateRoute {
  switch (autoReaderOf({ bot: states.bot, apiSaved: states.api === "token" }).reader) {
    case X_READER_BOT:
      return BOT;
    case X_READER_API:
      return apiRoute(states.api);
    case null:
      return noReader(states);
    default:
      throw new Error("unknown auto reader");
  }
}

function routeOf(choice: XReaderChoice, states: States): StateRoute {
  const { bot, api } = states;

  switch (choice) {
    case "auto":
      return autoRoute(states);
    case X_READER_BOT:
      return bot === "ready" ? BOT : { kind: "none", note: NOTE_OF_BOT_STATE[bot] };
    case X_READER_API:
      return apiRoute(api);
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
  const [choice, bot, { auth, limits }] = await Promise.all([
    chosenXReader(ports),
    xBotState(ports),
    loadXApi(ports),
  ]);
  const route = routeOf(choice, { bot, api: auth.kind });

  if (route.kind !== X_READER_API) return route;

  return auth.kind === "token"
    ? { kind: X_READER_API, token: auth.token, limits, changed }
    : { kind: "none", note: NOTE_OF_API_STATE[auth.kind] };
}

export function xReaderReads(db: Database) {
  return [
    xReaderRead(db),
    db
      .select({ sealed: xApiSettings.sealedToken })
      .from(xApiSettings)
      .where(eq(xApiSettings.id, 1)),
    db.select().from(grokBotSettings).where(eq(grokBotSettings.id, 1)),
  ] as const;
}

export interface OpenedXReaders {
  readonly choice: XReaderChoice;
  readonly api: XApiAuth;
  readonly bot: OpenedGrokBot | null;
  readonly tried: typeof X_READER_BOT | typeof X_READER_API | null;
  readonly keyUnopened: boolean;
}

const readerOfNote = (note: XReadNote | null) =>
  ([X_READER_BOT, X_READER_API] as const).find((reader) =>
    X_READER_FAILURES[reader].some((failure) => failure === note),
  ) ?? null;

export async function openedXReaders(
  secrets: Ports["secrets"],
  [[chosen], [savedApi], [savedBot]]: RowsOf<ReturnType<typeof xReaderReads>>,
): Promise<OpenedXReaders> {
  const choice = chosen?.reader ?? "auto";
  const [api, bot] = await Promise.all([
    xApiAuthOf(secrets, savedApi?.sealed),
    openedGrokBot(secrets, savedBot),
  ]);
  const connection = connectionOf(secrets, bot);
  const route = routeOf(choice, {
    bot: connection.kind === "ready" ? "ready" : connection.reason,
    api: api.kind,
  });

  return {
    choice,
    api,
    bot,
    tried: route.kind === "none" ? readerOfNote(route.note) : route.kind,
    keyUnopened:
      route.kind === "none" &&
      (route.note === "bot-key-unopened" || route.note === "api-key-unopened"),
  };
}
