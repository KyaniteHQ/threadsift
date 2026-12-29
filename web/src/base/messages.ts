import { createListeners } from "./listeners.ts";

const TITLE = "“{title}”";

interface Message {
  readonly text: string;
  readonly title?: string;
  readonly action?: Readonly<{ label: string; run: () => void; onEscape?: true }>;
}

export interface ShownMessage extends Message {
  readonly key: string;
  readonly opened: number;
}

interface Messages {
  readonly show: (key: string, message: Message) => void;
  readonly showLast: (key: string, message: Message) => void;
  readonly close: (key: string) => void;
  readonly closeTitled: () => void;
  readonly titledClosings: () => number;
  readonly shown: () => ReadonlyArray<ShownMessage>;
  readonly subscribe: (changed: () => void) => () => void;
}

export function partsOf({ text, title }: Pick<Message, "text" | "title">) {
  const [before = "", after = ""] = title === undefined ? [text] : text.split(TITLE);

  return { before, title: title === undefined ? null : `“${title}”`, after };
}

function createMessages(): Messages {
  let shown: ReadonlyArray<ShownMessage> = [];
  const { subscribe, tell } = createListeners();
  let openings = 0;
  let titledClosings = 0;

  const change = (next: ReadonlyArray<ShownMessage>): void => {
    shown = next;
    tell();
  };

  const showLast: Messages["showLast"] = (key, message) => {
    openings += 1;
    change([...shown.filter((each) => each.key !== key), { ...message, key, opened: openings }]);
  };

  return {
    show: (key, message) => {
      const held = shown.find((each) => each.key === key);

      if (held === undefined) {
        showLast(key, message);
      } else {
        change(
          shown.map((each) => (each === held ? { ...message, key, opened: held.opened } : each)),
        );
      }
    },
    showLast,
    close: (key) => {
      if (shown.some((each) => each.key === key)) change(shown.filter((each) => each.key !== key));
    },
    closeTitled: () => {
      titledClosings += 1;
      change(shown.filter(({ title }) => title === undefined));
    },
    titledClosings: () => titledClosings,
    shown: () => shown,
    subscribe,
  };
}

export const MESSAGES = createMessages();

export function act({ key, action }: ShownMessage): void {
  MESSAGES.close(key);
  action?.run();
}
