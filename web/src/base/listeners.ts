export interface Listeners {
  readonly subscribe: (changed: () => void) => () => void;
  readonly tell: () => void;
}

export function createListeners(): Listeners {
  const listeners = new Set<() => void>();

  return {
    subscribe: (changed) => {
      listeners.add(changed);

      return () => {
        listeners.delete(changed);
      };
    },
    tell: () => {
      for (const changed of listeners) changed();
    },
  };
}
