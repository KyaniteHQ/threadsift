import { SECRET_INPUT_MAX } from "../../../src/core/contract/secret-input.ts";
import { FIELD_TEXT } from "../base/text.ts";

export const TOKEN = {
  name: "token",
  type: "password",
  autoComplete: "off",
  required: true,
  maxLength: SECRET_INPUT_MAX,
} as const;

export const SAVED_TOKEN = { ...TOKEN, placeholder: FIELD_TEXT.saved } as const;
