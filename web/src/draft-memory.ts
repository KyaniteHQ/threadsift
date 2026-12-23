export interface OldCopy {
  readonly holding: string | null;
}

interface HeldDraft {
  readonly text: string | null;
  readonly old: OldCopy | null;
}

const held = new Map<string, HeldDraft>();

export function heldDraft(key: string): HeldDraft | null {
  return held.get(key) ?? null;
}

export function holdDraft(key: string, draft: HeldDraft): void {
  held.set(key, draft);
}

export function releaseDraft(key: string): void {
  held.delete(key);
}

export function heldDraftKeys(): ReadonlyArray<string> {
  return [...held.keys()];
}
