import { READING_PROGRESS_MAX } from "../../src/core/contract/reading-progress.ts";
import type { ReadingProgress } from "../../src/core/contract/reading-progress.ts";
import { sameText } from "./progress-sender.ts";
import type { Identity, Measurement, ProgressSender } from "./progress-sender.ts";
import { openingOf } from "./remembered-item.ts";
import type { Opening } from "./remembered-item.ts";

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

export interface ReadingRecord {
  readonly moved: (percent: ReadingProgress | null) => void;
  readonly fits: () => void;
  readonly keep: () => void;
  readonly flush: () => void;
}

class VisitRecord implements ReadingRecord {
  private readonly identity: () => Identity;
  private readonly senders: Senders;
  private readonly visit: Opening;
  private opening: Identity | null;
  private completed: Identity | null = null;
  private waiting: Measurement | null = null;
  private sent: string | null = null;

  constructor(identity: () => Identity, senders: Senders, visit: Opening) {
    this.identity = identity;
    this.senders = senders;
    this.visit = visit;
    this.opening = identity();
  }

  readonly moved = (percent: ReadingProgress | null): void => {
    const at = this.identity();

    this.opening = null;
    if (percent === READING_PROGRESS_MAX) this.completed = at;
    this.waiting =
      this.completed !== null && sameText(this.completed, at)
        ? { ...at, percent, readToEnd: true }
        : { ...at, percent };
  };

  readonly fits = (): void => {
    const { opening } = this;

    if (opening === null || !sameText(opening, this.identity())) return;

    this.opening = null;
    this.completed = opening;
    this.waiting = { ...opening, percent: READING_PROGRESS_MAX };
    this.visit.fitted();
    this.send();
  };

  readonly keep = (): void => {
    this.act();
    this.send();
  };

  readonly flush = (): void => {
    this.act();

    const record = this.due();

    this.senders.flush(record, this.refusal(record));
  };

  private act(): void {
    if (this.waiting !== null) this.visit.acted();
  }

  private send(): void {
    const record = this.due();

    if (record !== null) this.senders.keep(record, this.refusal(record));
  }

  private due(): Measurement | null {
    const record = this.waiting;

    this.waiting = null;

    if (record === null || JSON.stringify(record) === this.sent) return null;

    this.sent = JSON.stringify(record);

    return record;
  }

  private refusal(record: Measurement | null): () => void {
    const key = JSON.stringify(record);

    return () => {
      if (this.sent === key) this.sent = null;
    };
  }
}

export function createReadingRecord(
  identity: () => Identity,
  senders: Senders,
  visit: Opening,
): ReadingRecord {
  return new VisitRecord(identity, senders, visit);
}

type Records = (identity: () => Identity) => ReadingRecord;

export function recordsOf(database: string, id: number, sender: () => ProgressSender): Records {
  const senders = sendersOf(id, sender);
  const opening = openingOf(database, id);

  return (identity) => createReadingRecord(identity, senders, opening);
}
