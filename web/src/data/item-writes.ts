import type { Item } from "../../../src/core/contract/item-wire.ts";

export type Origin = "read" | "outdated-read" | "write";

export type WriteAnswer = Readonly<{ kind: "stored" | "changed"; item: Item }>;

export interface Write {
  readonly id: number;
  readonly number: number;
}

export type Written = (id: number) => boolean;

export interface ItemWrites {
  readonly leave: (id: number) => Write;
  readonly settle: (write: Write, how: "answered" | "lost") => Exclude<Origin, "read">;
  readonly since: () => Written;
  readonly quiet: (id: number) => Promise<void>;
}

interface Track {
  readonly ended: PromiseWithResolvers<void> | null;
  readonly open: number;
  readonly used: number;
  readonly touched: number;
}

const UNTOUCHED: Track = { ended: null, open: 0, used: 0, touched: 0 };

class TabWrites implements ItemWrites {
  private readonly tracks = new Map<number, Track>();
  private clock = 0;

  private trackOf(id: number): Track {
    return this.tracks.get(id) ?? UNTOUCHED;
  }

  private tick(): number {
    this.clock += 1;

    return this.clock;
  }

  readonly leave: ItemWrites["leave"] = (id) => {
    const track = this.trackOf(id);
    const number = this.tick();

    this.tracks.set(id, {
      ...track,
      ended: track.ended ?? Promise.withResolvers(),
      open: track.open + 1,
      touched: number,
    });

    return { id, number };
  };

  readonly settle: ItemWrites["settle"] = ({ id, number }, how) => {
    const { ended, open, used } = this.trackOf(id);
    const counts = how === "answered" && number > used;

    if (open === 1) ended?.resolve();

    this.tracks.set(id, {
      ended: open === 1 ? null : ended,
      open: open - 1,
      used: counts ? number : used,
      touched: this.tick(),
    });

    return counts ? "write" : "outdated-read";
  };

  readonly quiet: ItemWrites["quiet"] = (id) =>
    this.trackOf(id).ended?.promise ?? Promise.resolve();

  readonly since: ItemWrites["since"] = () => {
    const began = this.clock;

    return (id) => {
      const { open, touched } = this.trackOf(id);

      return open > 0 || touched > began;
    };
  };
}

export function createItemWrites(): ItemWrites {
  return new TabWrites();
}
