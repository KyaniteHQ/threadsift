import { useCallback, useId, useRef, useState } from "react";
import type { ChangeEvent } from "react";

import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import { exceedsPastedText } from "../../../src/core/contract/pasted-text-contract.ts";
import { blurOnEscape } from "../base/blur-on-escape.ts";
import { UNKNOWN_LANGUAGE } from "../base/language.ts";
import { useFocusOnMount, useGuard } from "../base/use-form.ts";
import { useLeaveQuestion } from "../base/use-leave-question.ts";
import { useLoadedDatabase } from "../data/database-context.ts";
import { sendPastedText } from "../data/keeping-api.ts";
import { AssertiveNote } from "../kit/Alert.tsx";
import { ConfirmAction } from "../kit/ConfirmAction.tsx";
import { PASTED_TEXT, TEXT_NOT_REMOVED, TEXT_NOT_SAVED } from "./reader-text.ts";

type FieldProps = Readonly<{
  detail: ItemDetail;
  reload: () => void;
  saved: () => void;
  close: () => void;
}>;

function baseAfter(base: Readonly<{ on: ItemDetail; refused: boolean }>, shown: ItemDetail) {
  const follows = base.refused || shown.postText === base.on.postText;

  return follows && shown.revision !== base.on.revision ? { on: shown, refused: false } : base;
}

function useDraft({ detail, reload, saved }: FieldProps) {
  const database = useLoadedDatabase();
  const { guard, busy } = useGuard();
  const [held, setHeld] = useState({ on: detail, refused: false });
  const [draft, setDraft] = useState(detail.postText ?? "");
  const [problem, setProblem] = useState<keyof typeof TEXT_NOT_SAVED | null>(null);
  const { id } = detail;
  const base = baseAfter(held, detail);
  const tooLong = exceedsPastedText(draft);
  const canSave = !busy && !tooLong && draft.trim() !== "";

  if (base !== held) setHeld(base);

  useLeaveQuestion(busy || draft !== (base.on.postText ?? ""));

  const save = useCallback(() => {
    if (!canSave) return;

    guard(async () => {
      setProblem(null);

      const { kind } = await sendPastedText(
        id,
        { text: draft, revision: base.on.revision },
        database,
      );

      if (kind === "saved") {
        saved();
        reload();
        return;
      }

      setProblem(kind);

      if (kind === "changed") {
        setHeld({ on: base.on, refused: true });
        reload();
      }
    });
  }, [base, canSave, database, draft, guard, id, reload, saved]);

  return { draft, setDraft, busy, canSave, tooLong, problem, save };
}

function TextField(props: FieldProps) {
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const { draft, setDraft, busy, canSave, tooLong, problem, save } = useDraft(props);

  useFocusOnMount(field);

  const type = useCallback(
    ({ currentTarget }: ChangeEvent<HTMLTextAreaElement>) => {
      setDraft(currentTarget.value);
    },
    [setDraft],
  );

  return (
    <div className="rd-nt">
      <label htmlFor={id}>{PASTED_TEXT.field}</label>
      <textarea
        ref={field}
        id={id}
        className="nt-field pt-field"
        dir="auto"
        lang={UNKNOWN_LANGUAGE}
        value={draft}
        readOnly={busy}
        onChange={type}
        onKeyDown={blurOnEscape}
      />
      <div className="nt-acts">
        <button type="button" className="btn" aria-disabled={!canSave} onClick={save}>
          {PASTED_TEXT.save}
        </button>
        <button
          type="button"
          className="btn btn-quiet"
          aria-disabled={busy || undefined}
          onClick={() => {
            if (!busy) props.close();
          }}
        >
          {PASTED_TEXT.cancel}
        </button>
      </div>
      <AssertiveNote className="nt-msg">
        {tooLong ? PASTED_TEXT.tooLong : problem === null ? null : TEXT_NOT_SAVED[problem]}
      </AssertiveNote>
    </div>
  );
}

export function PastedText({
  detail,
  reload,
  announce,
}: Readonly<{ detail: ItemDetail; reload: () => void; announce: (text: string) => void }>) {
  const database = useLoadedDatabase();
  const { id, postText, revision } = detail;
  const [field, setField] = useState<"unused" | "open" | "closed">("unused");
  const [kept, setKept] = useState<keyof typeof TEXT_NOT_REMOVED | null>(null);
  const openButton = useRef<HTMLButtonElement>(null);

  useFocusOnMount(openButton, field === "closed");

  const close = useCallback(() => {
    setField("closed");
  }, []);

  const saved = useCallback(() => {
    close();
    announce(PASTED_TEXT.saved);
  }, [announce, close]);

  const remove = useCallback(async () => {
    const { kind } = await sendPastedText(id, { text: null, revision }, database);

    setKept(kind === "saved" ? null : kind);
    reload();
    openButton.current?.focus();
    if (kind === "saved") announce(PASTED_TEXT.removed);
  }, [announce, database, id, reload, revision]);

  return (
    <>
      {postText === null ? <p className="rd-note">{PASTED_TEXT.missing}</p> : null}
      {field === "open" ? (
        <TextField detail={detail} reload={reload} saved={saved} close={close} />
      ) : (
        <div className="nt-acts pt-acts">
          <button
            ref={openButton}
            type="button"
            className="btn"
            onClick={() => {
              setKept(null);
              setField("open");
            }}
          >
            {postText === null ? PASTED_TEXT.paste : PASTED_TEXT.edit}
          </button>
          {postText === null ? null : (
            <ConfirmAction
              key={revision}
              label={PASTED_TEXT.remove}
              question={PASTED_TEXT.removeAsk}
              busyLabel={PASTED_TEXT.removing}
              failure={TEXT_NOT_REMOVED.failed}
              act={remove}
            />
          )}
          <AssertiveNote className="nt-msg">
            {kept === null ? null : TEXT_NOT_REMOVED[kept]}
          </AssertiveNote>
        </div>
      )}
    </>
  );
}
