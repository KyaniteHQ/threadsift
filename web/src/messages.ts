interface Message {
  readonly text: string;
  readonly action?: Readonly<{ label: string; run: () => void; onEscape?: true }>;
}

export interface ShownMessage extends Message {
  readonly key: string;
}

interface Messages {
  readonly show: (key: string, message: Message) => void;
  readonly close: (key: string) => void;
  readonly shown: () => ReadonlyArray<ShownMessage>;
  readonly subscribe: (changed: () => void) => () => void;
}

function createMessages(): Messages {
  let shown: ReadonlyArray<ShownMessage> = [];
  const listeners = new Set<() => void>();

  const change = (next: ReadonlyArray<ShownMessage>): void => {
    shown = next;
    for (const changed of listeners) changed();
  };

  return {
    show: (key, message) => {
      const next = { ...message, key };

      change(
        shown.some((each) => each.key === key)
          ? shown.map((each) => (each.key === key ? next : each))
          : [...shown, next],
      );
    },
    close: (key) => {
      if (shown.some((each) => each.key === key)) change(shown.filter((each) => each.key !== key));
    },
    shown: () => shown,
    subscribe: (changed) => {
      listeners.add(changed);

      return () => {
        listeners.delete(changed);
      };
    },
  };
}

export const MESSAGES = createMessages();
