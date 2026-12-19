export const REDDIT_ACCOUNT_STATES = ["connected", "expired"] as const;

export const REDDIT_ACCOUNT_VIEW_STATES = [
  "no-sealing-key",
  "none",
  ...REDDIT_ACCOUNT_STATES,
  "unreadable",
] as const;
