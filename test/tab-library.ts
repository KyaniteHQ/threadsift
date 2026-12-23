import assert from "node:assert/strict";

import type { Item } from "../src/core/contract/item-wire.ts";
import type { ReadMarkRequest } from "../src/core/contract/reading-progress.ts";
import type { WriteAnswer } from "../web/src/item-writes.ts";
import type { MarkAnswer } from "../web/src/marks.ts";
import type { Measurement } from "../web/src/progress-sender.ts";
import { itemOf } from "./list-fixtures.ts";

export const ID = 7;

export interface Moment {
  readonly library: number;
  readonly text: number;
  readonly revision: number;
  readonly read: boolean;
  readonly percent: number | null;
  readonly marks: number;
  readonly foreign: number;
}

export interface Press {
  readonly read: boolean;
  readonly made: Moment;
  readonly number: number;
}

export const libraryName = (library: number): string => `library-${String(library)}`;

export class StoredItem {
  now: Moment = {
    library: 0,
    text: 0,
    revision: 0,
    read: false,
    percent: null,
    marks: 0,
    foreign: 0,
  };
  readonly stored: Array<number> = [];
  private readonly texts = new Map([[0, this.now]]);

  item(): Item {
    const { revision, read, percent } = this.now;

    return { ...itemOf(ID, 1), revision, readToEnd: read, readingProgress: percent };
  }

  at(revision: number): Moment {
    return this.texts.get(revision) ?? assert.fail(`no revision ${String(revision)}`);
  }

  private change(next: Partial<Moment>): void {
    this.now = { ...this.now, ...next };
    if (this.now.library === 0) this.texts.set(this.now.revision, this.now);
  }

  markElsewhere(): void {
    const { read, revision, marks, foreign } = this.now;

    this.change({
      read: !read,
      percent: null,
      revision: revision + 1,
      marks: marks + 1,
      foreign: foreign + 1,
    });
  }

  replaceText(): void {
    const { text, revision } = this.now;

    this.change({ text: text + 1, revision: revision + 1, read: false, percent: null });
  }

  replaceLibrary(): void {
    this.change({
      library: this.now.library + 1,
      text: 0,
      revision: 0,
      read: false,
      percent: null,
    });
  }

  mark({ read, itemRevision }: Readonly<ReadMarkRequest>, press: Press): MarkAnswer {
    const { now } = this;

    assert.equal(read, press.read, "a request asked for the opposite of the last press");

    if (now.library !== 0) return { kind: "library-changed" };

    if (itemRevision !== now.revision) return { kind: "changed", item: this.item() };

    assert.equal(press.made.text, now.text, "a mark pressed on old text reached its replacement");
    assert.equal(press.made.foreign, now.foreign, "a mark overwrote one its owner had not seen");
    this.stored.push(press.number);
    this.change({
      read,
      percent: read || !now.read ? now.percent : null,
      revision: now.revision + 1,
      marks: now.marks + 1,
    });

    return { kind: "stored", item: this.item() };
  }

  measure(record: Measurement, moved: Moment): WriteAnswer | null {
    const { now } = this;

    if (record.database !== libraryName(now.library)) return null;

    if (record.itemRevision !== now.revision || record.revision !== now.text) {
      return { kind: "changed", item: this.item() };
    }

    assert.equal(moved.marks, now.marks, "a measurement took effect after a later mark");
    assert.equal(moved.text, now.text, "a measurement took effect on a later text");
    this.change({
      percent: record.percent,
      read: now.read || record.percent === 100 || record.readToEnd === true,
    });

    return { kind: "stored", item: this.item() };
  }
}
