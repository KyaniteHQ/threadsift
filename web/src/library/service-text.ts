import type { ServiceTrouble } from "../../../src/core/contract/waiting-contract.ts";
import { settingPath } from "../base/address.ts";
import { plural } from "../base/plural.ts";
import { DIGEST_FAILURE_CAUSES } from "../base/text.ts";
import { X_NOTICES, dailyNote } from "../base/x-text.ts";

const CAUSES = { ...X_NOTICES, ...DIGEST_FAILURE_CAUSES } as const;

const CREDIT_USED = "Your X API credit is used up. Add credits on X.";

export const SERVICE_LINKS = {
  "x-api": { to: settingPath("x-posts"), label: "Check the X API" },
  "grok-bot": { to: settingPath("grok-bot"), label: "Check the Grok Bot" },
  provider: { to: settingPath("ai"), label: "Check the AI provider" },
} as const;

const X_LINKS = { one: "1 X link waits.", many: "{count} X links wait." } as const;

const LINES = {
  "grok-bot": { ...SERVICE_LINKS["grok-bot"], ...X_LINKS },
  "x-api": { ...SERVICE_LINKS["x-api"], ...X_LINKS },
  provider: {
    ...SERVICE_LINKS.provider,
    one: "1 item waits to be sorted.",
    many: "{count} items wait to be sorted.",
  },
  "x-credit": {
    ...SERVICE_LINKS["x-api"],
    one: "Your X API credit lasts about 1 more day.",
    many: "Your X API credit lasts about {count} more days.",
  },
} as const;

export function serviceLineOf(trouble: ServiceTrouble) {
  const { to, label, one, many } = LINES[trouble.service];

  if (trouble.service !== "x-credit") {
    return {
      text: [CAUSES[trouble.cause], dailyNote(trouble.cause), plural(trouble.waiting, one, many)]
        .filter(Boolean)
        .join(" "),
      to,
      label,
    };
  }

  return { text: trouble.days === 0 ? CREDIT_USED : plural(trouble.days, one, many), to, label };
}
