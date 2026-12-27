import type { ReadingState } from "../../../src/core/contract/item-contract.ts";
import { READING_PROGRESS_MAX } from "../../../src/core/contract/reading-progress.ts";
import type { ReadingProgress } from "../../../src/core/contract/reading-progress.ts";
import { MINUTE_MS } from "../../../src/core/contract/time-units.ts";
import { sameText } from "../store/progress-sender.ts";
import type { Identity, Measurement, ProgressSender } from "../store/progress-sender.ts";
import { openingOf } from "../store/remembered-item.ts";
import type { Opening } from "../store/remembered-item.ts";

const SENT_AGAIN_WITHIN_MS = 5 * MINUTE_MS;

export interface Senders {
  readonly keep: (record: Measurement, refused: () => void) => void;
  readonly flush: (record: Measurement | null, refused: () => void) => void;
}

export function sendersOf(id: number, sender: () => ProgressSender): Senders {
  return {
    keep: (record, refused) => {
      sender().keep(id, record, refused);
    },
    flush: (record, refused) => {
      sender().flush(id, record, refused);
    },
  };
}

export interface Observed {
  readonly identity: () => Identity;
  readonly state: () => ReadingState | null;
}

export interface ReadingRecord {
  readonly moved: (percent: ReadingProgress | null) => void;
  readonly fits: () => void;
  readonly keep: () => void;
  readonly flush: () => void;
}

class VisitRecord implements ReadingRecord {
  private readonly identity: () => Identity;
  private readonly state: () => ReadingState | null;
  private readonly senders: Senders;
  private readonly visit: Opening;
  private opening: Identity | null;
  private completed: Identity | null = null;
  private waiting: Measurement | null = null;
  private sent: string | null = null;
  private measuredAt = 0;
  private measuredIn: ReadingState | null = null;
  private refused = false;

  constructor({ identity, state }: Observed, senders: Senders, visit: Opening) {
    this.identity = identity;
    this.state = state;
    this.senders = senders;
    this.visit = visit;
    this.opening = identity();
  }

  readonly moved = (percent: ReadingProgress | null): void => {
    const at = this.identity();

    this.opening = null;
    this.measuredAt = Date.now();
    this.measuredIn = this.state();
    this.refused = false;
    if (percent === READING_PROGRESS_MAX) this.completed = at;
    this.waiting =
      this.completed !== null && sameText(this.completed, at)
        ? { ...at, percent, readToEnd: true }
        : { ...at, percent };
    this.visit.acted();
  };

  readonly fits = (): void => {
    const { opening } = this;

    if (opening === null || !sameText(opening, this.identity())) return;

    this.opening = null;
    this.completed = opening;
    this.measuredAt = Date.now();
    this.measuredIn = this.state();
    this.refused = false;
    this.waiting = { ...opening, percent: READING_PROGRESS_MAX };
    this.visit.fitted();
    this.keep();
  };

  readonly keep = (): void => {
    const record = this.due();

    if (record !== null) this.senders.keep(record, this.refusal(record));
  };

  readonly flush = (): void => {
    const record = this.due();

    this.senders.flush(record, this.refusal(record));
  };

  private due(): Measurement | null {
    const record = this.waiting;
    const again = this.refused;

    this.waiting = null;
    this.refused = false;

    if (again && Date.now() - this.measuredAt > SENT_AGAIN_WITHIN_MS) return null;

    if (record === null || JSON.stringify(record) === this.sent) return null;

    const due = again ? this.restamped(record) : record;

    if (due === null) return null;

    this.sent = JSON.stringify(due);

    return due;
  }

  private restamped(record: Measurement): Measurement | null {
    const now = this.identity();
    const { database, revision, percent } = record;

    if (sameText(record, now) || database !== now.database || revision !== now.revision) {
      return record;
    }

    if (this.mayBeMarkedUnread()) return null;

    return {
      ...now,
      percent: percent === READING_PROGRESS_MAX ? READING_PROGRESS_MAX - 1 : percent,
    };
  }

  private mayBeMarkedUnread(): boolean {
    const state = this.state();

    return state === null || (state === "unread" && this.measuredIn !== "unread");
  }

  private refusal(record: Measurement | null): () => void {
    const key = JSON.stringify(record);

    return () => {
      if (this.sent !== key) return;

      this.sent = null;
      if (this.waiting !== null) return;

      this.waiting = record;
      this.refused = true;
    };
  }
}

export function createReadingRecord(
  observed: Observed,
  senders: Senders,
  visit: Opening,
): ReadingRecord {
  return new VisitRecord(observed, senders, visit);
}

type Records = (observed: Observed) => ReadingRecord;

export function recordsOf(database: string, id: number, sender: () => ProgressSender): Records {
  const senders = sendersOf(id, sender);
  const opening = openingOf(database, id);

  return (observed) => createReadingRecord(observed, senders, opening);
}
