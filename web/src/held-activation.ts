let held: (() => Promise<boolean>) | null = null;

export function holdActivation(next: (() => Promise<boolean>) | null): void {
  held = next;
}

export function settleActivation(): Promise<boolean> {
  return held === null ? Promise.resolve(false) : held();
}
