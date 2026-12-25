import type { Item } from "../../../src/core/contract/item-wire.ts";
import { READING_PROGRESS_MAX } from "../../../src/core/contract/reading-progress.ts";
import type { ReadingProgressRequest } from "../../../src/core/contract/reading-progress.ts";
import type { ItemWrites, Origin, WriteAnswer } from "./item-writes.ts";

export type Measurement = Readonly<ReadingProgressRequest> & { readonly itemRevision: number };

export interface ProgressSender {
  readonly keep: (id: number, record: Measurement, refused: () => void) => void;
  readonly flush: (id: number, record: Measurement | null, refused: () => void) => void;
}

export interface ProgressOutcome {
  readonly answered: (item: Item, origin: Origin) => void;
  readonly lost: () => void;
  readonly confirm: (id: number) => Promise<boolean>;
}

interface Sending {
  readonly record: Measurement;
  readonly refused: () => void;
}

interface Lane {
  open: number;
  overlapped: boolean;
  confirming: boolean;
  latest: Sending | null;
}

type Put = (id: number, record: Measurement) => Promise<WriteAnswer>;

export const NO_PROGRESS_SENDER: ProgressSender = {
  keep: () => {},
  flush: () => {},
};

function completes({ percent, readToEnd }: Measurement): boolean {
  return percent === READING_PROGRESS_MAX || readToEnd === true;
}

export type Identity = Pick<Measurement, "database" | "revision" | "itemRevision">;

export function sameText(left: Identity, right: Identity): boolean {
  return (
    left.database === right.database &&
    left.revision === right.revision &&
    left.itemRevision === right.itemRevision
  );
}

function carrying(waiting: Sending | null, next: Sending): Sending {
  return waiting !== null &&
    completes(waiting.record) &&
    !completes(next.record) &&
    sameText(waiting.record, next.record)
    ? { ...next, record: { ...next.record, readToEnd: true } }
    : next;
}

class ProgressLanes implements ProgressSender {
  private readonly lanes = new Map<number, Lane>();
  private readonly put: Put;
  private readonly writes: ItemWrites;
  private readonly outcome: ProgressOutcome;

  constructor(put: Put, writes: ItemWrites, outcome: ProgressOutcome) {
    this.put = put;
    this.writes = writes;
    this.outcome = outcome;
  }

  readonly keep: ProgressSender["keep"] = (id, record, refused) => {
    const lane = this.laneOf(id);
    const sending = carrying(lane.latest, { record, refused });

    if (lane.open > 0) lane.latest = sending;
    else void this.send(id, sending);
  };

  readonly flush: ProgressSender["flush"] = (id, record, refused) => {
    const lane = this.lanes.get(id);
    const waiting = lane?.latest ?? null;
    const final = record === null ? waiting : carrying(waiting, { record, refused });

    if (lane !== undefined) lane.latest = null;
    if (final !== null) void this.send(id, final);
  };

  private laneOf(id: number): Lane {
    const lane = this.lanes.get(id) ?? {
      open: 0,
      overlapped: false,
      confirming: false,
      latest: null,
    };

    this.lanes.set(id, lane);

    return lane;
  }

  private async send(id: number, { record, refused }: Sending): Promise<void> {
    const lane = this.laneOf(id);

    lane.overlapped ||= lane.open > 0;
    lane.open += 1;

    const write = this.writes.leave(id);
    const answer = await this.put(id, record).catch(() => null);
    const origin = this.writes.settle(write, answer === null ? "lost" : "answered");

    lane.open -= 1;

    if (answer?.kind !== "stored") refused();

    if (answer === null) {
      this.outcome.lost();
    } else {
      this.outcome.answered(answer.item, origin);

      if (lane.latest !== null && lane.latest.record.itemRevision < answer.item.revision) {
        lane.latest = null;
      }
    }

    await this.proceed(id);
  }

  private async proceed(id: number): Promise<void> {
    const lane = this.laneOf(id);

    if (lane.open > 0 || lane.confirming) return;

    const { latest } = lane;

    if (latest !== null) {
      lane.latest = null;
      await this.send(id, latest);
    } else if (lane.overlapped) {
      lane.confirming = true;
      const confirmed = await this.outcome.confirm(id);
      lane.confirming = false;
      lane.overlapped = !confirmed || lane.open > 0;
      await this.proceed(id);
    } else this.lanes.delete(id);
  }
}

export function createProgressSender(
  put: Put,
  writes: ItemWrites,
  outcome: ProgressOutcome,
): ProgressSender {
  return new ProgressLanes(put, writes, outcome);
}
