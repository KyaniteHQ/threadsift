import type {
  OlderSwapRequest,
  Shelf,
  ShelfItem,
} from "../../../src/core/contract/shelf-contract.ts";
import { createListeners } from "../base/listeners.ts";
import { isRestoring } from "../base/unavailable.ts";
import type { Restoring } from "../base/unavailable.ts";

export type ShelfAnswer =
  | { readonly kind: "read"; readonly shelf: Shelf }
  | { readonly kind: "library-changed" }
  | { readonly kind: "no-route" };

export interface ShelfCalls {
  readonly read: (signal: AbortSignal) => Promise<ShelfAnswer>;
  readonly swap: (request: Readonly<OlderSwapRequest>) => Promise<ShelfItem | Restoring>;
  readonly replaced: () => void;
  readonly otherVersion: () => void;
}

export interface ShownShelf {
  readonly shelf: Shelf | null;
  readonly settled: boolean;
  readonly another: "offered" | "swapping" | "failed" | "restoring" | "none";
}

export interface ShelfStore {
  readonly read: () => void;
  readonly another: () => void;
  readonly shown: () => ShownShelf;
  readonly subscribe: (changed: () => void) => () => void;
}

const FAILED = { kind: "failed" } as const;

function afterRead({ another, shelf }: ShownShelf, { day, older }: Shelf): ShownShelf["another"] {
  const isRefused = another === "failed" || another === "restoring";

  return isRefused && shelf?.day === day && shelf.older?.id === older?.id ? another : "offered";
}

class OwnerShelf implements ShelfStore {
  private readonly calls: ShelfCalls;
  private readonly listeners = createListeners();
  private view: ShownShelf = { shelf: null, settled: false, another: "offered" };
  private reading: Readonly<AbortController> | null = null;
  private readAfterwards = false;

  constructor(calls: ShelfCalls) {
    this.calls = calls;
  }

  readonly shown: ShelfStore["shown"] = () => this.view;

  readonly subscribe: ShelfStore["subscribe"] = this.listeners.subscribe;

  readonly read: ShelfStore["read"] = () => {
    if (this.view.another === "swapping") {
      this.readAfterwards = true;

      return;
    }

    this.reading?.abort();
    this.reading = new AbortController();
    void this.load(this.reading);
  };

  readonly another: ShelfStore["another"] = () => {
    const { shelf, another } = this.view;

    if (shelf === null || shelf.older === null || another === "swapping" || another === "none") {
      return;
    }

    this.reading?.abort();
    this.reading = null;
    this.change({ another: "swapping" });
    void this.swap(shelf, shelf.older);
  };

  private change(next: Readonly<Partial<ShownShelf>>): void {
    this.view = { ...this.view, ...next };
    this.listeners.tell();
  }

  private async load(running: Readonly<AbortController>): Promise<void> {
    const answer = await this.calls.read(running.signal).catch(() => FAILED);

    if (this.reading !== running) return;

    this.reading = null;

    switch (answer.kind) {
      case "read":
        this.change({
          shelf: answer.shelf,
          settled: true,
          another: afterRead(this.view, answer.shelf),
        });
        break;
      case "no-route":
        this.change({ shelf: null, settled: true });
        this.calls.otherVersion();
        break;
      case "library-changed":
        this.change({ settled: true });
        this.calls.replaced();
        break;
      case "failed":
        this.change({ settled: true });
        break;
      default:
        answer satisfies never;
    }
  }

  private async swap(shelf: Shelf, replaced: ShelfItem): Promise<void> {
    const older = await this.calls
      .swap({ replaces: replaced.id, day: shelf.day })
      .catch(() => null);
    const reads = older === null || isRestoring(older) || this.readAfterwards;

    this.readAfterwards = false;

    if (older === null) this.change({ another: "failed" });
    else if (isRestoring(older)) this.change({ another: "restoring" });
    else if (older.id === replaced.id) this.change({ another: "none" });
    else this.change({ shelf: { ...shelf, older }, another: "offered" });

    if (reads) this.read();
  }
}

export function createShelf(calls: ShelfCalls): ShelfStore {
  return new OwnerShelf(calls);
}

const NOTHING_SHOWN: ShownShelf = { shelf: null, settled: true, another: "none" };

export const NO_SHELF: ShelfStore = {
  read: () => {},
  another: () => {},
  shown: () => NOTHING_SHOWN,
  subscribe: () => () => {},
};

export function shelvedIds(shelf: Shelf | null): ReadonlyArray<number> {
  return shelf === null
    ? []
    : [shelf.reading, ...shelf.newToday, shelf.older].flatMap((item) =>
        item === null ? [] : [item.id],
      );
}
