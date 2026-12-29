import { eq } from "drizzle-orm";

import { X_READER_API } from "../../../core/contract/x-api-contract.ts";
import { X_READER_BOT } from "../../../core/contract/x-settings-contract.ts";
import type {
  AutoReason,
  XReaderChoice,
  XBotState,
  XSettingsView,
} from "../../../core/contract/x-settings-contract.ts";
import { evenIfOvertaken } from "../../../core/kernel/guards.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { xSettings } from "../../../core/schema/schema.ts";
import { grokBotConnection } from "../../ai/core/grok-bot-ready.ts";
import type { GrokBotConnection } from "../../ai/core/grok-bot-ready.ts";
import { writeStartingXFetches, xApiTokenState } from "./x-api-token.ts";

type SettingsPorts = Pick<Ports, "db" | "secrets">;

interface AutoReader {
  readonly reader: typeof X_READER_BOT | typeof X_READER_API | null;
  readonly because: AutoReason;
}

export function autoReaderOf({
  bot,
  apiSaved,
}: Readonly<{ bot: XBotState; apiSaved: boolean }>): AutoReader {
  if (bot === "ready") return { reader: X_READER_BOT, because: "bot-ready" };

  return apiSaved
    ? { reader: X_READER_API, because: "api-token-saved" }
    : { reader: null, because: "no-reader" };
}

export function xReaderRead(db: Ports["db"]) {
  return db.select({ reader: xSettings.reader }).from(xSettings).where(eq(xSettings.id, 1));
}

export function xReaderOf(row: Readonly<{ reader: XReaderChoice }> | undefined): XReaderChoice {
  return row?.reader ?? "auto";
}

async function saveXReader(
  ports: Readonly<Pick<Ports, "db" | "jobs">>,
  reader: XReaderChoice,
): Promise<void> {
  await writeStartingXFetches(
    ports,
    evenIfOvertaken(
      ports.db
        .insert(xSettings)
        .values({ id: 1, reader })
        .onConflictDoUpdate({ target: xSettings.id, set: { reader } }),
    ),
  );
}

export function xBotStateOf(connection: Readonly<GrokBotConnection>): XBotState {
  return connection.kind === "ready" ? "ready" : connection.reason;
}

export async function readXSettings(ports: Readonly<SettingsPorts>): Promise<XSettingsView> {
  const [[chosen], connection, api] = await Promise.all([
    xReaderRead(ports.db),
    grokBotConnection(ports),
    xApiTokenState(ports),
  ]);

  const bot = xBotStateOf(connection);
  const { because } = autoReaderOf({ bot, apiSaved: api === "saved" });

  return { reader: xReaderOf(chosen), bot, auto: { because } };
}

export async function chooseXReader(
  ports: Readonly<SettingsPorts & Pick<Ports, "jobs">>,
  reader: XReaderChoice,
): Promise<XSettingsView> {
  await saveXReader(ports, reader);

  return readXSettings(ports);
}
