import { z } from "zod";

import type { Instance } from "./instance.ts";

export const ADDRESS =
  "https://api2.cursor.sh/automations/webhook/00000000-0000-4000-8000-000000000000";

export const OTHER_ADDRESS = "https://example.com/automations/webhook/other";

export const KEY = "grok-bot-key-that-must-never-leave-the-server";

export const PATH = "/api/settings/grok-bot";

const RowSchema = z.object({
  webhook_url: z.string(),
  sealed_key: z.string(),
  updated_at: z.number(),
});

export const saved = (instance: Instance) =>
  instance.database.rows(
    RowSchema,
    "select webhook_url, sealed_key, updated_at from grok_bot_settings",
  );
