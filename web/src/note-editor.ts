import { EditorIdSchema, newEditorId } from "./database-storage.ts";
import type { EditorId } from "./database-storage.ts";
import { changeStorage } from "./storage-change.ts";

const TAB_EDITOR = "threadsift.note-editor";

const CLAIMS = "threadsift.note-editor-claim.";

const holder = newEditorId();

function inherited(): EditorId | null {
  try {
    return EditorIdSchema.nullable().catch(null).parse(sessionStorage.getItem(TAB_EDITOR));
  } catch {
    return null;
  }
}

function claimed(editor: EditorId): boolean {
  const key = CLAIMS + editor;

  try {
    const held = localStorage.getItem(key);

    if (held !== null && held !== holder) return false;

    localStorage.setItem(key, holder);

    return localStorage.getItem(key) === holder;
  } catch {
    return false;
  }
}

function ownEditor(): EditorId {
  const kept = inherited();

  if (kept !== null && claimed(kept)) return kept;

  const made = newEditorId();

  claimed(made);
  changeStorage(() => {
    sessionStorage.setItem(TAB_EDITOR, made);
  });

  return made;
}

let editor = ownEditor();

addEventListener("pagehide", () => {
  const key = CLAIMS + editor;

  changeStorage(() => {
    if (localStorage.getItem(key) === holder) localStorage.removeItem(key);
  });
});

addEventListener("pageshow", (event) => {
  if (event.persisted && !claimed(editor)) editor = ownEditor();
});

export function editorOfDocument(): EditorId {
  return editor;
}
