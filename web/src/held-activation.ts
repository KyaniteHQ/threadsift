type Settle = () => Promise<boolean>;

interface Held {
  armed: boolean;
  stopped: boolean;
  settle: Settle;
}

let held: Held | null = null;

export function holdActivation() {
  const mine: Held = { armed: false, stopped: false, settle: () => Promise.resolve(false) };

  held = mine;

  return {
    arm(armed: boolean, settle: Settle): void {
      mine.armed = armed;
      mine.settle = settle;
    },
    release(): void {
      if (held === mine) held = null;
    },
  };
}

export function stopActivation(): void {
  if (held !== null) held.stopped = true;
}

export function settleActivation(): Promise<boolean> {
  return held !== null && held.armed && !held.stopped ? held.settle() : Promise.resolve(false);
}
