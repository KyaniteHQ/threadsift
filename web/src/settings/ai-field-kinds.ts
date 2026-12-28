import {
  AI_URL_MAX,
  AI_EFFORT_MAX,
  AI_MODEL_MAX,
  isCliProvider,
  keyOptional,
} from "../../../src/core/contract/provider-families.ts";
import type { Provider } from "../../../src/core/contract/provider-families.ts";
import { SECRET_INPUT_MAX } from "../../../src/core/contract/secret-input.ts";
import { FIELD_TEXT } from "../base/text.ts";
import type { SavedKey } from "./use-ai-form.ts";

const URL_KIND = {
  name: "baseUrl",
  type: "url",
  autoComplete: "off",
  required: true,
  maxLength: AI_URL_MAX,
} as const;

const PUBLIC_URL_KIND = { ...URL_KIND, pattern: "https://.+" } as const;

export const FIELD_KINDS = {
  baseUrl: URL_KIND,
  model: {
    name: "model",
    type: "text",
    autoComplete: "off",
    required: true,
    maxLength: AI_MODEL_MAX,
  },
  effort: {
    name: "effort",
    type: "text",
    autoComplete: "off",
    required: false,
    maxLength: AI_EFFORT_MAX,
  },
  key: {
    name: "key",
    type: "password",
    autoComplete: "new-password",
    required: false,
    maxLength: SECRET_INPUT_MAX,
  },
} as const;

const OPTIONAL_MODEL_KIND = { ...FIELD_KINDS.model, required: false } as const;

const REQUIRED_KEY_KIND = { ...FIELD_KINDS.key, required: true } as const;

const SAVED_KEY_KIND = { ...FIELD_KINDS.key, placeholder: FIELD_TEXT.saved } as const;

function keyKindFor(provider: Provider, savedKey: SavedKey) {
  if (savedKey === "applies") return SAVED_KEY_KIND;

  return keyOptional(provider) && savedKey !== "unreadable" ? FIELD_KINDS.key : REQUIRED_KEY_KIND;
}

export function kindFor(
  name: keyof typeof FIELD_KINDS,
  provider: Provider,
  { publicOnly, savedKey }: Readonly<{ publicOnly: boolean; savedKey: SavedKey }>,
) {
  if (name === "effort") return FIELD_KINDS.effort;

  if (name === "key") return keyKindFor(provider, savedKey);

  if (name === "model") return isCliProvider(provider) ? OPTIONAL_MODEL_KIND : FIELD_KINDS.model;

  return publicOnly ? PUBLIC_URL_KIND : FIELD_KINDS.baseUrl;
}
