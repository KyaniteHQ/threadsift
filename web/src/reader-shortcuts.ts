export const SHORTCUTS = { note: "N", contents: "C" } as const;

export type Shortcut = (typeof SHORTCUTS)[keyof typeof SHORTCUTS];
