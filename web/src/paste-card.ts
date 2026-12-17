import type { FetchResult } from "../../src/core/contract/fetch-results.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { whereOf } from "../../src/core/contract/link-place.ts";
import { isXStoppedReadNote } from "../../src/core/contract/x-read-note.ts";
import type { SaveTarget } from "./api.ts";
import {
  CARD_TITLES,
  digestFailureText,
  NOTICES,
  failureTitleOf,
  noticeDetail,
  processingTitle,
} from "./text.ts";
import type { NoteKey, NoticeKey } from "./text.ts";
import { waitText } from "./wait-text.ts";
import { X_API_KEPT_NOTICES } from "./x-api-text.ts";
import { X_COPY_RESULT } from "./x-text.ts";

export type Shown = Readonly<{ seq: number; url: string }> &
  (
    | { readonly kind: "notice"; readonly key: NoticeKey; readonly retry: SaveTarget | null }
    | {
        readonly kind: "item";
        readonly itemId: number;
        readonly known: boolean;
        readonly refreshed: boolean;
      }
  );

export interface Face {
  readonly icon: "spin" | "check" | "refresh" | "warn";
  readonly tone: "tone-acc" | "tone-ok" | "tone-warn";
  readonly title: string;
  readonly name: string | null;
  readonly note: string | null;
  readonly wait: Item["wait"];
  readonly itemTitle: string | null;
  readonly alert: boolean;
  readonly closes: boolean;
  readonly actions: "open" | "open-retry" | "retry" | "dismiss" | "none";
}

function noteOfResult(result: FetchResult): NoteKey | null {
  switch (result) {
    case "ok":
    case "not-requested":
    case "timeout":
    case "network":
      return null;
    case "refused":
    case "unsupported":
    case "redirect-limit":
    case "redirect-stopped":
    case "unresolved":
    case "status":
    case "no-title":
    case "unreadable":
    case "github-token":
      return result;
    default: {
      const exhaustive: never = result;

      return exhaustive;
    }
  }
}

export function offersFetchRetry(item: Readonly<Item>) {
  return (
    item.status === "ready" &&
    (isXStoppedReadNote(item.xNote) || (item.retry === "paste" && item.digestOutcome === "none"))
  );
}

export function rejectsToken(item: Readonly<Item>): boolean {
  return item.status === "ready" && item.fetch === "github-token";
}

function noteOf(item: Readonly<Item>): NoticeKey | null {
  if (item.status === "processing") {
    return null;
  }

  if (item.xNote !== null) {
    return item.xNote;
  }

  if (item.fetch === null || item.fetch === "ok") {
    return null;
  }

  if (item.fetch === "github-token") {
    return "github-token";
  }

  if (item.source === "x" && item.fetch === "unreadable") {
    return item.title === null ? "x-unreadable" : "x-kept";
  }

  if (item.title !== null) return "title-kept";

  return noteOfResult(item.fetch);
}

type SavedOutcome = "added" | "digested" | "refreshed" | "unchanged";

type SavedAs = Readonly<{ known: boolean; refreshed: boolean }>;

function savedOutcomeOf(item: Readonly<Item>, saved: Readonly<SavedAs>): SavedOutcome {
  if (!saved.known) {
    return item.digestTitle !== null && item.digestOutcome === "none" ? "digested" : "added";
  }

  return saved.refreshed && item.fetch === "ok" ? "refreshed" : "unchanged";
}

function savedLook(note: string | null, outcome: SavedOutcome) {
  if (note !== null) {
    return { icon: "warn", tone: "tone-warn" } as const;
  }

  return outcome === "refreshed"
    ? ({ icon: "refresh", tone: "tone-acc" } as const)
    : ({ icon: "check", tone: "tone-ok" } as const);
}

function reasonOf(item: Readonly<Item>, key: NoticeKey | null) {
  if (item.status === "failed") return failureTitleOf(item);

  if (key === null) return null;

  return isXStoppedReadNote(item.xNote) && item.fetch === "unreadable"
    ? X_API_KEPT_NOTICES[item.xNote]
    : NOTICES[key];
}

function readResult(item: Readonly<Item>) {
  const key = noteOf(item);
  const reason = reasonOf(item, key);
  const saved =
    item.xNote === null ||
    key === null ||
    key === "x-fewer-replies" ||
    isXStoppedReadNote(item.xNote)
      ? null
      : item.title === null
        ? X_COPY_RESULT.link
        : X_COPY_RESULT.kept;
  return { reason, saved };
}

export function fetchNote(item: Readonly<Item>): string | null {
  const { reason, saved } = readResult(item);
  return saved === null ? reason : `${reason} ${saved}`;
}

function digestNotice(item: Readonly<Item>): string | null {
  return item.digestOutcome === "failed" ? digestFailureText(item.digestTitle !== null) : null;
}

function notes(...lines: ReadonlyArray<string | null>): string | null {
  return lines.filter(Boolean).join(" ") || null;
}

export function itemNotice(item: Readonly<Item>): string | null {
  return notes(fetchNote(item), digestNotice(item));
}

function savedFace(item: Readonly<Item>, saved: Readonly<SavedAs>): Face {
  const note = itemNotice(item);
  const outcome = savedOutcomeOf(item, saved);

  const title = outcome === "digested" ? item.digestTitle : item.title;

  return {
    ...savedLook(note, outcome),
    title: CARD_TITLES[outcome],
    name: title ?? whereOf(item),
    note,
    wait: null,
    itemTitle: title,
    alert: false,
    closes: true,
    actions: item.xNote === "bot-timed-out" && item.retry === "paste" ? "open-retry" : "open",
  };
}

function readingFace(item: Readonly<Item>): Face {
  const { wait } = item;

  return {
    icon: "spin",
    tone: "tone-acc",
    title: processingTitle(item),
    name: item.title ?? whereOf(item),
    note: wait === null ? null : waitText(wait, Date.now()),
    wait,
    itemTitle: null,
    alert: false,
    closes: false,
    actions: "none",
  };
}

function failedFace(item: Readonly<Extract<Item, { status: "failed" }>>): Face {
  const { reason, saved } = readResult(item);
  return {
    icon: "warn",
    tone: "tone-warn",
    title: reason ?? failureTitleOf(item),
    name: item.title ?? whereOf(item),
    note: notes(saved, digestNotice(item)),
    wait: null,
    itemTitle: null,
    alert: true,
    closes: true,
    actions: "retry",
  };
}

function itemFace(item: Readonly<Item>, saved: Readonly<SavedAs>): Face {
  switch (item.status) {
    case "processing":
      return readingFace(item);
    case "failed":
      return failedFace(item);
    case "ready":
      return savedFace(item, saved);
    default: {
      const exhaustive: never = item;

      return exhaustive;
    }
  }
}

export function faceOf(shown: Readonly<Shown>, items: ReadonlyArray<Item>): Face | null {
  if (shown.kind === "notice") {
    return {
      icon: "warn",
      tone: "tone-warn",
      title: NOTICES[shown.key],
      name: null,
      note: noticeDetail(shown.key, shown.retry === null ? "paste" : "retry"),
      wait: null,
      itemTitle: null,
      alert: true,
      closes: false,
      actions: shown.retry === null ? "dismiss" : "retry",
    };
  }

  const item = items.find((each) => each.id === shown.itemId);

  return item === undefined ? null : itemFace(item, shown);
}

export function announcementsOf(face: Readonly<Face> | null) {
  if (face === null) {
    return { polite: "", alert: "" };
  }

  const said = [face.name === null ? face.title : `${face.title}: ${face.name}`, face.note]
    .filter(Boolean)
    .join(". ");

  return face.alert ? { polite: "", alert: said } : { polite: said, alert: "" };
}
