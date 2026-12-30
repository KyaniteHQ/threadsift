import type { ServiceTrouble } from "../../../src/core/contract/waiting-contract.ts";
import { settingPath } from "../base/address.ts";
import { plural } from "../base/plural.ts";
import { X_NOTICES } from "../base/x-text.ts";

const PROVIDER_CAUSES = {
  "provider-down": "Your AI provider doesn’t answer.",
  "key-refused": "Your AI provider rejected its key or sign-in.",
  "model-unusable": "Your AI provider rejected the saved model or effort level.",
} as const;

const LINKS_ONE = "1 X link waits.";
const LINKS_MANY = "{count} X links wait.";
const ITEMS_ONE = "1 item waits to be sorted.";
const ITEMS_MANY = "{count} items wait to be sorted.";
const TRIES = "Threadsift tries again every day.";
const CREDIT_ONE = "Your X API credit lasts about 1 more day.";
const CREDIT_MANY = "Your X API credit lasts about {count} more days.";
const CREDIT_LAST = "Your X API credit runs out within a day.";

const X_API = { to: settingPath("x-posts"), label: "Check the X API" } as const;

interface ServiceLineText {
  readonly text: string;
  readonly to: string;
  readonly label: string;
}

export function serviceLineOf(trouble: ServiceTrouble): ServiceLineText {
  switch (trouble.service) {
    case "grok-bot":
    case "x-api": {
      const waiting = plural(trouble.waiting, LINKS_ONE, LINKS_MANY);
      const link =
        trouble.service === "x-api"
          ? X_API
          : { to: settingPath("grok-bot"), label: "Check the Grok Bot" };

      return { text: `${X_NOTICES[trouble.cause]} ${waiting} ${TRIES}`, ...link };
    }
    case "provider": {
      const waiting = plural(trouble.waiting, ITEMS_ONE, ITEMS_MANY);

      return {
        text: `${PROVIDER_CAUSES[trouble.cause]} ${waiting} ${TRIES}`,
        to: settingPath("ai"),
        label: "Check the AI provider",
      };
    }
    case "x-credit":
      return {
        text: trouble.days === 0 ? CREDIT_LAST : plural(trouble.days, CREDIT_ONE, CREDIT_MANY),
        ...X_API,
      };
    default:
      return trouble satisfies never;
  }
}
