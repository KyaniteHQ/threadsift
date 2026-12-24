export const INSTALL_TARGETS = ["container", "cloudflare"] as const;

export type InstallTarget = (typeof INSTALL_TARGETS)[number];

export const CONFIG_HOMES = ["environment", "secret"] as const;

export type ConfigHome = (typeof CONFIG_HOMES)[number];

export const RESET_WAYS = ["log", ...CONFIG_HOMES] as const;

export type ResetWay = (typeof RESET_WAYS)[number];

export const LOG_RESET_CODE_BYTES = 32;
export const LOG_RESET_CODE_LIFETIME_MS = 15 * 60_000;
export const LOG_RESET_CODE_WINDOW_MS = 60_000;
export const LOG_RESET_ACTIVATION_WINDOW_MS = 10 * 60_000;
export const LOG_RESET_CODE_LABEL = "Owner reset code:";

export function logResetStamp(issuedAt: number): string {
  return `${new Date(issuedAt).toISOString().slice(0, 19)}Z`;
}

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
  "reset-expired",
  "no-owner",
] as const;

export type RefusalCode = (typeof REFUSAL_CODES)[number];

export const DATABASE_HEADER = "threadsift-database";

export const LIBRARY_CHANGED_CODE = "library-changed";

export const NO_ITEM_CODE = "no-item";

export const ITEM_CHANGED_CODE = "item-changed";

export const SIGNED_IN_AGAIN_CODE = "signed-in-again";

export const TOO_LATE_CODE = "too-late";

export const TOO_EARLY_CODE = "too-early";

export const NOW_HEADER = "threadsift-now";
