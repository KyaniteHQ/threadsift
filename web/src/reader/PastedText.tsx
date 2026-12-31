import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ChangeEvent, ReactNode } from "react";

import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import { exceedsPastedText } from "../../../src/core/contract/pasted-text-contract.ts";
import { blurOnEscape } from "../base/blur-on-escape.ts";
import { useFocusOnMount, useGuard } from "../base/use-form.ts";
import { useLoadedDatabase } from "../data/database-context.ts";
import { sendPastedText } from "../data/keeping-api.ts";
import { AssertiveNote } from "../kit/Alert.tsx";
import { MAIN_BUTTON_CLASS, PLAIN_BUTTON_CLASS, TEXT_BUTTON_CLASS } from "../kit/button-class.ts";
import { Button } from "../kit/Button.tsx";
import { ConfirmAction } from "../kit/ConfirmAction.tsx";
import { AREA_CLASS, LABEL_CLASS } from "../kit/field-class.ts";
import { HEADING_CLASS, PROBLEM_CLASS, SECTION_CLASS } from "./reader-class.ts";
import { PASTED_TEXT, TEXT_NOT_REMOVED, TEXT_NOT_SAVED } from "./reader-text.ts";

const MISSING_CLASS = "mt-6 grid gap-3 first:mt-0";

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
    <div className="grid grid-cols-1 gap-3">
      <div className="grid grid-cols-1 gap-1">
        <label htmlFor={id} className={LABEL_CLASS}>
          {PASTED_TEXT.field}
        </label>
        <textarea
          ref={field}
          id={id}
          rows={8}
          className={AREA_CLASS}
          dir="auto"
          value={draft}
          readOnly={busy}
          onChange={type}
          onKeyDown={blurOnEscape}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button className={MAIN_BUTTON_CLASS} blocked={!canSave} onClick={save}>
          {PASTED_TEXT.save}
        </Button>
        <Button className={PLAIN_BUTTON_CLASS} blocked={busy} onClick={props.close}>
          {PASTED_TEXT.cancel}
        </Button>
      </div>
      <AssertiveNote className={PROBLEM_CLASS}>
        {tooLong ? PASTED_TEXT.tooLong : problem === null ? null : TEXT_NOT_SAVED[problem]}
      </AssertiveNote>
    </div>
  );
}

function usePastedText({ detail, reload, announce }: PastedProps) {
  const database = useLoadedDatabase();
  const { id, revision } = detail;
  const pasted = detail.postText !== null;
  const [field, setField] = useState<"unused" | "open" | "closed">("unused");
  const [kept, setKept] = useState<keyof typeof TEXT_NOT_REMOVED | null>(null);
  const pasteButton = useRef<HTMLButtonElement>(null);
  const changeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (field === "closed") (pasted ? changeButton : pasteButton).current?.focus();
  }, [field, pasted]);

  const open = useCallback(() => {
    setKept(null);
    setField("open");
  }, []);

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
    setField("closed");
    if (kind === "saved") announce(PASTED_TEXT.removed);
  }, [announce, database, id, reload, revision]);

  const editing = field === "open";

  return { pasted, editing, kept, pasteButton, changeButton, open, close, saved, remove };
}

type PastedProps = Readonly<{
  detail: ItemDetail;
  reload: () => void;
  announce: (text: string) => void;
}>;

export function PastedText({
  children,
  ...props
}: PastedProps & { readonly children?: ReactNode }) {
  const { detail, reload } = props;
  const { pasted, editing, kept, pasteButton, changeButton, open, close, saved, remove } =
    usePastedText(props);
  const title = useId();

  return (
    <section
      className={pasted ? SECTION_CLASS : MISSING_CLASS}
      aria-labelledby={pasted ? title : undefined}
    >
      {pasted ? (
        <div className="flex flex-wrap items-start justify-between gap-x-6">
          <h2 id={title} className={HEADING_CLASS} tabIndex={-1}>
            {PASTED_TEXT.title}
          </h2>
          {editing ? null : (
            <div className="group flex flex-wrap gap-x-5 has-[fieldset]:pb-2">
              <Button
                ref={changeButton}
                id={`${title}-edit`}
                className={`group-has-[fieldset]:hidden ${TEXT_BUTTON_CLASS}`}
                aria-labelledby={`${title}-edit ${title}`}
                onClick={open}
              >
                {PASTED_TEXT.edit}
              </Button>
              <ConfirmAction
                key={detail.revision}
                label={PASTED_TEXT.remove}
                about={title}
                question={PASTED_TEXT.removeAsk}
                busyLabel={PASTED_TEXT.removing}
                failure={TEXT_NOT_REMOVED.failed}
                act={remove}
              />
            </div>
          )}
        </div>
      ) : (
        <p className="max-w-form text-body">{PASTED_TEXT.missing}</p>
      )}
      <AssertiveNote className={PROBLEM_CLASS}>
        {kept === null ? null : TEXT_NOT_REMOVED[kept]}
      </AssertiveNote>
      {editing ? (
        <TextField detail={detail} reload={reload} saved={saved} close={close} />
      ) : pasted ? (
        children
      ) : (
        <Button ref={pasteButton} className={PLAIN_BUTTON_CLASS} onClick={open}>
          {PASTED_TEXT.paste}
        </Button>
      )}
    </section>
  );
}
