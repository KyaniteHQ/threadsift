import { useCallback, useId, useRef, useState } from "react";
import type { ChangeEvent } from "react";

import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import { exceedsPastedText } from "../../../src/core/contract/pasted-text-contract.ts";
import { blurOnEscape } from "../base/blur-on-escape.ts";
import { useFocusOnMount, useGuard } from "../base/use-form.ts";
import { useLoadedDatabase } from "../data/database-context.ts";
import { sendPastedText } from "../data/keeping-api.ts";
import { AssertiveNote } from "../kit/Alert.tsx";
import { ConfirmAction } from "../kit/ConfirmAction.tsx";
import { PASTED_TEXT, TEXT_NOT_SAVED } from "./reader-text.ts";

type FieldProps = Readonly<{
  detail: ItemDetail;
  reload: () => void;
  saved: () => void;
  close: () => void;
}>;

function useDraft({ detail, reload, saved }: FieldProps) {
  const database = useLoadedDatabase();
  const { guard, busy } = useGuard();
  const [opened, setOpened] = useState<ItemDetail | null>(detail);
  const [draft, setDraft] = useState(detail.postText ?? "");
  const [problem, setProblem] = useState<keyof typeof TEXT_NOT_SAVED | null>(null);
  const { id, postText, revision } = detail;
  const read = opened === null || opened.postText === postText ? revision : opened.revision;
  const tooLong = exceedsPastedText(draft);
  const canSave = !busy && !tooLong && draft.trim() !== "";

  const save = useCallback(() => {
    if (!canSave) return;

    guard(async () => {
      setProblem(null);

      const { kind } = await sendPastedText(id, { text: draft, revision: read }, database).catch(
        () => ({ kind: "failed" }) as const,
      );

      if (kind === "saved") {
        saved();
        reload();
        return;
      }

      setProblem(kind);

      if (kind === "changed") {
        setOpened(null);
        reload();
      }
    });
  }, [canSave, database, draft, guard, id, read, reload, saved]);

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
        value={draft}
        readOnly={busy}
        onChange={type}
        onKeyDown={blurOnEscape}
      />
      <div className="nt-acts">
        <button type="button" className="btn btn-acc" aria-disabled={!canSave} onClick={save}>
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

function RemoveText({
  detail: { id, revision },
  reload,
  removed,
}: Readonly<Pick<FieldProps, "detail" | "reload"> & { removed: () => void }>) {
  const database = useLoadedDatabase();

  const remove = useCallback(async () => {
    const { kind } = await sendPastedText(id, { text: null, revision }, database);

    reload();

    if (kind !== "saved") throw new Error("The text was not removed");

    removed();
  }, [database, id, reload, removed, revision]);

  return (
    <ConfirmAction
      label={PASTED_TEXT.remove}
      question={PASTED_TEXT.removeAsk}
      busyLabel={PASTED_TEXT.removing}
      failure={PASTED_TEXT.removeFailed}
      act={remove}
    />
  );
}

export function PastedText({
  detail,
  reload,
  announce,
}: Readonly<{ detail: ItemDetail; reload: () => void; announce: (text: string) => void }>) {
  const [field, setField] = useState<"unused" | "open" | "closed">("unused");
  const openButton = useRef<HTMLButtonElement>(null);

  useFocusOnMount(openButton, field === "closed");

  const close = useCallback(() => {
    setField("closed");
  }, []);

  const saved = useCallback(() => {
    close();
    announce(PASTED_TEXT.saved);
  }, [announce, close]);

  const removed = useCallback(() => {
    openButton.current?.focus();
    announce(PASTED_TEXT.removed);
  }, [announce]);

  return (
    <>
      {detail.postText === null ? <p className="rd-note">{PASTED_TEXT.missing}</p> : null}
      {field === "open" ? (
        <TextField detail={detail} reload={reload} saved={saved} close={close} />
      ) : (
        <div className="nt-acts pt-acts">
          <button
            ref={openButton}
            type="button"
            className="btn"
            onClick={() => {
              setField("open");
            }}
          >
            {detail.postText === null ? PASTED_TEXT.paste : PASTED_TEXT.edit}
          </button>
          {detail.postText === null ? null : (
            <RemoveText detail={detail} reload={reload} removed={removed} />
          )}
        </div>
      )}
    </>
  );
}
