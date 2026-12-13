import { z } from "zod";

import { changeStorage } from "./storage-change.ts";

export const NOTE_DRAFTS = "threadsift.note-draft.";

export const RESTORE_FINGERPRINTS = "threadsift.restore.";

export const MODEL_LAYOUTS = "threadsift.model-layouts.";

type StoragePrefix = typeof NOTE_DRAFTS | typeof RESTORE_FINGERPRINTS | typeof MODEL_LAYOUTS;

const PREFIXES: ReadonlyArray<StoragePrefix> = [NOTE_DRAFTS, RESTORE_FINGERPRINTS, MODEL_LAYOUTS];

const ENTERED = "threadsift.database";

const EnteredSchema = z.object({ database: z.string().min(1).nullable(), askedAt: z.number() });

const WHOLE_ID = /^\d+$/u;

const EDITOR_ID = /^[\da-f]{32}$/u;

const EDITOR_BYTES = 16;

interface EntryOwner {
  readonly prefix: StoragePrefix;
  readonly database: string | null;
  readonly id: number;
}

function ownerOfKey(key: string): EntryOwner | undefined {
  const prefix = PREFIXES.find((each) => key.startsWith(each));

  if (prefix === undefined) return undefined;

  const parts = key.slice(prefix.length).split(".");
  const [first, second, editor] = parts;
  const [database, id] = second === undefined ? [null, first] : [first, second];

  if (
    parts.length > (prefix === NOTE_DRAFTS ? 3 : 2) ||
    database === "" ||
    id === undefined ||
    !WHOLE_ID.test(id) ||
    (editor !== undefined && !EDITOR_ID.test(editor))
  ) {
    return undefined;
  }

  return { prefix, database: database ?? null, id: Number(id) };
}

function removeEntriesWhere(removes: (key: string) => boolean): void {
  for (const key of Object.keys(localStorage)) {
    if (removes(key)) localStorage.removeItem(key);
  }
}

function enteredBefore(): z.infer<typeof EnteredSchema> | null {
  try {
    return EnteredSchema.parse(JSON.parse(localStorage.getItem(ENTERED) ?? "null"));
  } catch {
    return null;
  }
}

export function enterDatabase(database: string, askedAt: number): void {
  changeStorage(() => {
    const entered = enteredBefore();

    if (entered !== null && entered.database !== database && entered.askedAt >= askedAt) return;

    localStorage.setItem(
      ENTERED,
      JSON.stringify({ database, askedAt: Math.max(askedAt, entered?.askedAt ?? askedAt) }),
    );

    removeEntriesWhere((key) => {
      const owner = ownerOfKey(key);

      return owner !== undefined && owner.database !== database;
    });
  });
}

export function forgetLibraryEntries(): void {
  changeStorage(() => {
    localStorage.setItem(ENTERED, JSON.stringify({ database: null, askedAt: Date.now() }));
    removeEntriesWhere((key) => PREFIXES.some((prefix) => key.startsWith(prefix)));
  });
}

export const EditorIdSchema = z.string().regex(EDITOR_ID).brand<"EditorId">();

export type EditorId = z.infer<typeof EditorIdSchema>;

export function newEditorId(): EditorId {
  return EditorIdSchema.parse(
    Array.from(crypto.getRandomValues(new Uint8Array(EDITOR_BYTES)), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join(""),
  );
}

function keyOf(prefix: StoragePrefix, database: string, id: number): string {
  return `${prefix}${database}.${String(id)}`;
}

function editorKeyOf(database: string, id: number, editor: EditorId): string {
  return `${keyOf(NOTE_DRAFTS, database, id)}.${editor}`;
}

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(database: string, key: string, text: string): boolean {
  return (
    enteredBefore()?.database === database &&
    changeStorage(() => {
      localStorage.setItem(key, text);
    })
  );
}

function unstore(key: string): boolean {
  return changeStorage(() => {
    localStorage.removeItem(key);
  });
}

export function readEntry(prefix: StoragePrefix, database: string, id: number): string | null {
  return stored(keyOf(prefix, database, id));
}

export function writeEntry(prefix: StoragePrefix, database: string, id: number, text: string) {
  return store(database, keyOf(prefix, database, id), text);
}

export function removeEntry(prefix: StoragePrefix, database: string, id: number): boolean {
  return unstore(keyOf(prefix, database, id));
}

export function readEditorDraft(database: string, id: number, editor: EditorId): string | null {
  return stored(editorKeyOf(database, id, editor));
}

export function writeEditorDraft(database: string, id: number, editor: EditorId, text: string) {
  return store(database, editorKeyOf(database, id, editor), text);
}

export function removeEditorDraft(database: string, id: number, editor: EditorId): boolean {
  return unstore(editorKeyOf(database, id, editor));
}

export function removeEntriesOf(prefix: StoragePrefix, database: string, id: number): void {
  changeStorage(() => {
    removeEntriesWhere((key) => {
      const owner = ownerOfKey(key);

      return owner?.prefix === prefix && owner.database === database && owner.id === id;
    });
  });
}
