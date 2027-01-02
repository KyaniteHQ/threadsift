import type { QueryClient } from "@tanstack/react-query";
import { flushSync } from "react-dom";

import { shownUrl } from "../../../src/core/contract/link-place.ts";
import { parseLink } from "../../../src/core/contract/links.ts";
import { createListeners } from "../base/listeners.ts";
import { MESSAGES } from "../base/messages.ts";
import { UNDO_LABEL } from "./delete-text.ts";
import { LATE_MS, UNDO_MS } from "./deletion.ts";
import { focusPage } from "./item-focus.ts";
import { after } from "./page-timer.ts";
import { WAITING, readAgain } from "./queries.ts";
import type { WaitingRead } from "./queries.ts";
import { deleteWaitingLink } from "./waiting-api.ts";
import type { PressedLink } from "./waiting-api.ts";

const REMOVAL_TEXT = {
  waiting: "Removing “{title}”",
  changed: "Couldn’t remove “{title}” because it changed.",
  failed: "Couldn’t remove “{title}”.",
  asleep: "“{title}” wasn’t removed because this tab was asleep.",
} as const;

type Removing = Readonly<ReadonlyMap<string, "waiting" | "sending">>;

type Waiting = Readonly<{ link: PressedLink; pressedAt: number; cancel: () => void }>;

export interface WaitingRemovals {
  readonly press: (link: PressedLink) => void;
  readonly keep: (url: string) => void;
  readonly keepSaved: (urls: ReadonlyArray<string>) => void;
  readonly pageHides: () => void;
  readonly leave: () => void;
  readonly removing: () => Removing;
  readonly subscribe: (changed: () => void) => () => void;
}

const keyOf = (url: string): string => `waiting-link-${url}`;

export const linkOf = (url: string): string =>
  URL.canParse(url) ? parseLink(url).normalizedUrl : url;

function withoutLink(read: Readonly<WaitingRead>, url: string): WaitingRead {
  const isRead = read.pages.some(({ links }) => links.some((link) => link.url === url));

  return {
    ...read,
    pages: read.pages.map(({ links, next, head }) => ({
      links: links.filter((link) => link.url !== url),
      next,
      head: head && { ...head, total: head.total - (isRead ? 1 : 0) },
    })),
  };
}

class TabRemovals implements WaitingRemovals {
  private readonly database: string;
  private readonly client: QueryClient;
  private readonly waiting = new Map<string, Waiting>();
  private readonly listeners = createListeners();
  private view: Removing = new Map();

  constructor(database: string, client: QueryClient) {
    this.database = database;
    this.client = client;
  }

  readonly removing: WaitingRemovals["removing"] = () => this.view;

  readonly subscribe: WaitingRemovals["subscribe"] = this.listeners.subscribe;

  readonly press: WaitingRemovals["press"] = (link) => {
    const { url } = link;

    if (this.view.has(url)) return;

    const cancel = after(UNDO_MS, () => {
      this.sendAll([url]);
    });

    this.waiting.set(url, { link, pressedAt: Date.now(), cancel });
    this.show(url, "waiting");
    MESSAGES.showLast(keyOf(url), {
      text: REMOVAL_TEXT.waiting,
      title: shownUrl(url),
      action: {
        label: UNDO_LABEL,
        onEscape: true,
        run: () => {
          flushSync(() => {
            this.keep(url);
          });
          if (document.activeElement === document.body) focusPage();
        },
      },
    });
  };

  readonly keep: WaitingRemovals["keep"] = (url) => {
    if (!this.stop(url)) return;

    MESSAGES.close(keyOf(url));
    this.show(url, null);
  };

  readonly keepSaved: WaitingRemovals["keepSaved"] = (urls) => {
    const saved = new Set(urls.map((url) => linkOf(url)));

    for (const url of Array.from(this.waiting.keys())) {
      if (saved.has(linkOf(url))) this.keep(url);
    }
  };

  readonly pageHides: WaitingRemovals["pageHides"] = () => {
    this.sendAll(Array.from(this.waiting.keys()));
  };

  readonly leave: WaitingRemovals["leave"] = () => {
    for (const url of Array.from(this.waiting.keys())) this.stop(url);
    this.publish(new Map());
  };

  private stop(url: string): boolean {
    this.waiting.get(url)?.cancel();

    return this.waiting.delete(url);
  }

  private sendAll(urls: ReadonlyArray<string>): void {
    for (const url of urls) {
      const pressed = this.waiting.get(url);

      if (pressed !== undefined) void this.send(pressed);
    }
  }

  private async send({ link, pressedAt }: Waiting): Promise<void> {
    const { url } = link;

    this.stop(url);

    if (Date.now() - pressedAt > UNDO_MS + LATE_MS) {
      this.show(url, null);
      this.tell(url, "asleep");

      return;
    }

    this.show(url, "sending");
    MESSAGES.close(keyOf(url));

    const answer = await deleteWaitingLink(link, this.database).catch(() => "failed" as const);

    if (!this.view.has(url)) return;

    if (answer === "removed") {
      this.client.setQueryData<WaitingRead>(
        WAITING.queryKey,
        (read) => read && withoutLink(read, url),
      );
    } else {
      this.tell(url, answer);
    }

    this.show(url, null);
    readAgain(this.client, WAITING.queryKey);
  }

  private tell(url: string, notice: "changed" | "failed" | "asleep"): void {
    MESSAGES.showLast(keyOf(url), { text: REMOVAL_TEXT[notice], title: shownUrl(url) });
  }

  private show(url: string, state: "waiting" | "sending" | null): void {
    const next = new Map(this.view);

    if (state === null) next.delete(url);
    else next.set(url, state);

    this.publish(next);
  }

  private publish(next: Removing): void {
    this.view = next;
    this.listeners.tell();
  }
}

export function createWaitingRemovals(database: string, client: QueryClient): WaitingRemovals {
  return new TabRemovals(database, client);
}
