export const SETUP_CODE_STATUSES = ["missing", "short", "set"] as const;

export type SetupCodeStatus = (typeof SETUP_CODE_STATUSES)[number];

export const OWNER_KEY_BYTES = 32;
export const OWNER_KEY_PREFIX = "tso_";
export const OWNER_KEY_PATTERN = new RegExp(
  `^${OWNER_KEY_PREFIX}[A-Za-z0-9_-]{${Math.ceil((OWNER_KEY_BYTES * 8) / 6)}}$`,
  "u",
);

export const REFUSAL_CODES = [
  "wrong-setup-code",
  "wrong-owner-key",
  "wrong-current-key",
  "wrong-reset-code",
  "owner-exists",
  "setup-missing",
  "setup-short",
  "owner-key-changed",
  "owner-key-required",
  "reset-missing",
  "reset-short",
  "reset-used",
  "no-owner",
] as const;

export type RefusalCode = (typeof REFUSAL_CODES)[number];
