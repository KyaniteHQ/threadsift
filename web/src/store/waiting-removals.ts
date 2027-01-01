import type { QueryClient } from "@tanstack/react-query";
import { flushSync } from "react-dom";

import { shownUrl } from "../../../src/core/contract/link-place.ts";
import { parseLink } from "../../../src/core/contract/links.ts";
import type { WaitingLinks } from "../../../src/core/contract/waiting-contract.ts";
import { createListeners } from "../base/listeners.ts";
import { MESSAGES } from "../base/messages.ts";
import { UNDO_LABEL } from "./delete-text.ts";
import { LATE_MS, UNDO_MS } from "./deletion.ts";
import { focusPage } from "./item-focus.ts";
import { after } from "./page-timer.ts";
import { WAITING, readAgain } from "./queries.ts";
import { deleteWaitingLink } from "./waiting-api.ts";

const REMOVAL_TEXT = {
  waiting: "Removing “{title}”",
  failed: "Couldn’t remove “{title}”.",
  asleep: "“{title}” wasn’t removed because this tab was asleep.",
} as const;

type Removing = Readonly<ReadonlyMap<string, "waiting" | "sending">>;

export interface WaitingRemovals {
  readonly press: (url: string) => void;
  readonly keep: (url: string) => void;
  readonly keepSaved: (urls: ReadonlyArray<string>) => void;
  readonly pageHides: () => void;
  readonly leave: () => void;
  readonly removing: () => Removing;
  readonly subscribe: (changed: () => void) => () => void;
}

const keyOf = (url: string): string => `waiting-link-${url}`;

const linkOf = (url: string): string => (URL.canParse(url) ? parseLink(url).normalizedUrl : url);

class TabRemovals implements WaitingRemovals {
  private readonly database: string;
  private readonly client: QueryClient;
  private readonly waiting = new Map<string, Readonly<{ pressedAt: number; cancel: () => void }>>();
  private readonly listeners = createListeners();
  private view: Removing = new Map();

  constructor(database: string, client: QueryClient) {
    this.database = database;
    this.client = client;
  }

  readonly removing: WaitingRemovals["removing"] = () => this.view;

  readonly subscribe: WaitingRemovals["subscribe"] = this.listeners.subscribe;

  readonly press: WaitingRemovals["press"] = (url) => {
    if (this.view.has(url)) return;

    const cancel = after(UNDO_MS, () => {
      void this.send(url);
    });

    this.waiting.set(url, { pressedAt: Date.now(), cancel });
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
    for (const url of Array.from(this.waiting.keys())) void this.send(url);
  };

  readonly leave: WaitingRemovals["leave"] = () => {
    for (const url of Array.from(this.waiting.keys())) this.stop(url);
    this.publish(new Map());
  };

  private stop(url: string): boolean {
    this.waiting.get(url)?.cancel();

    return this.waiting.delete(url);
  }

  private async send(url: string): Promise<void> {
    const pressedAt = this.waiting.get(url)?.pressedAt ?? 0;

    this.stop(url);

    if (Date.now() - pressedAt > UNDO_MS + LATE_MS) {
      this.show(url, null);
      this.tell(url, "asleep");

      return;
    }

    this.show(url, "sending");
    MESSAGES.close(keyOf(url));

    const removed = await deleteWaitingLink(url, this.database).then(
      () => true,
      () => false,
    );

    if (!this.view.has(url)) return;

    if (removed) {
      this.client.setQueryData<WaitingLinks>(
        WAITING.queryKey,
        (read) => read && { ...read, links: read.links.filter((link) => link.url !== url) },
      );
    } else {
      this.tell(url, "failed");
    }

    this.show(url, null);
    readAgain(this.client, WAITING.queryKey);
  }

  private tell(url: string, notice: "failed" | "asleep"): void {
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
