import { eq } from "drizzle-orm";

import { X_READER_API } from "../../../core/contract/x-api-contract.ts";
import type { XApiTokenState } from "../../../core/contract/x-api-contract.ts";
import { X_READER_BOT } from "../../../core/contract/x-settings-contract.ts";
import type {
  AutoReason,
  XReaderChoice,
  XBotState,
  XSettingsView,
} from "../../../core/contract/x-settings-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { xSettings } from "../../../core/kernel/schema.ts";
import { grokBotConnection } from "../../ai/core/grok-bot-ready.ts";
import { xApiTokenState } from "./x-api-token.ts";

type SettingsPorts = Pick<Ports, "db" | "secrets">;

export interface XReaders {
  readonly bot: XBotState;
  readonly api: XApiTokenState;
}

interface AutoReader {
  readonly reader: typeof X_READER_BOT | typeof X_READER_API | null;
  readonly because: AutoReason;
}

export function autoReaderOf({ bot, api }: Readonly<XReaders>): AutoReader {
  if (bot === "ready") return { reader: X_READER_BOT, because: "bot-ready" };

  return api === "saved"
    ? { reader: X_READER_API, because: "api-token-saved" }
    : { reader: null, because: "no-reader" };
}

export async function chosenXReader(ports: Readonly<Pick<Ports, "db">>): Promise<XReaderChoice> {
  const [row] = await ports.db
    .select({ reader: xSettings.reader })
    .from(xSettings)
    .where(eq(xSettings.id, 1));

  return row?.reader ?? "auto";
}

async function saveXReader(
  { db }: Readonly<Pick<Ports, "db">>,
  reader: XReaderChoice,
): Promise<void> {
  await db
    .insert(xSettings)
    .values({ id: 1, reader })
    .onConflictDoUpdate({ target: xSettings.id, set: { reader } });
}

export async function xBotState(
  ports: Readonly<Pick<Ports, "db" | "secrets">>,
): Promise<XBotState> {
  const connection = await grokBotConnection(ports);

  return connection.kind === "ready" ? "ready" : connection.reason;
}

export async function readXSettings(ports: Readonly<SettingsPorts>): Promise<XSettingsView> {
  const [reader, bot, api] = await Promise.all([
    chosenXReader(ports),
    xBotState(ports),
    xApiTokenState(ports),
  ]);

  return { reader, bot, api, auto: autoReaderOf({ bot, api }) };
}

export async function chooseXReader(
  ports: Readonly<SettingsPorts>,
  reader: XReaderChoice,
): Promise<XSettingsView> {
  await saveXReader(ports, reader);

  return readXSettings(ports);
}
