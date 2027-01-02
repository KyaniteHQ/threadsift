import { memo, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { FocusEvent, RefObject, SubmitEvent } from "react";

import { shownUrl } from "../../../src/core/contract/link-place.ts";
import type { WaitingLink } from "../../../src/core/contract/waiting-contract.ts";
import { RETRY_LABEL } from "../base/text.ts";
import { useEscape, useFocusOnMount } from "../base/use-form.ts";
import { useShell } from "../frame/shell-context.ts";
import { AssertiveNote } from "../kit/Alert.tsx";
import { LoadMore } from "../kit/LoadMore.tsx";
import { useLoadMoreFocus } from "../kit/use-load-more-focus.ts";
import { UNDO_LABEL } from "../store/delete-text.ts";
import { keepWaitingLink } from "../store/queries.ts";
import type { useLibraryPaste } from "./use-library-paste.ts";
import { WAITING_LINKS, unfoldLabel, waitingLinkText } from "./waiting-text.ts";

const SHOWN_FIRST = 2;

type LibraryLinks = Readonly<ReturnType<typeof useLibraryPaste>>;

function FixForm({
  url,
  locked,
  send,
  close,
}: Readonly<{
  url: string;
  locked: boolean;
  send: LibraryLinks["send"];
  close: () => void;
}>) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [missing, setMissing] = useState(false);

  useFocusOnMount(field);
  useEscape(close, form);
  useEffect(() => keepWaitingLink(url), [url]);

  const typing = useCallback(() => {
    setMissing(false);
  }, []);

  const submit = useCallback(
    (event: SubmitEvent<HTMLFormElement>) => {
      event.preventDefault();

      const typed = field.current?.value.trim() ?? "";

      setMissing(typed === "");

      if (typed === "") field.current?.focus();
      else if (!locked) send({ kind: "paste", url: typed, replaces: url });
    },
    [locked, send, url],
  );

  return (
    <form ref={form} className="wl-fix" noValidate onSubmit={submit}>
      <label className="vh" htmlFor={id}>
        {WAITING_LINKS.address}
      </label>
      <div className="lined">
        <input
          ref={field}
          id={id}
          type="text"
          inputMode="url"
          enterKeyHint="done"
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          defaultValue={url}
          aria-invalid={missing}
          aria-describedby={`${id}-missing`}
          onChange={typing}
        />
      </div>
      <AssertiveNote id={`${id}-missing`} className="fld-err min-h-[1lh]">
        {missing ? WAITING_LINKS.addressMissing : null}
      </AssertiveNote>
      <div className="wl-acts">
        <button type="submit" className="btn" aria-disabled={locked || undefined}>
          {WAITING_LINKS.save}
        </button>
        <button type="button" className="btn btn-quiet" onClick={close}>
          {WAITING_LINKS.cancel}
        </button>
      </div>
    </form>
  );
}

type RowProps = Readonly<{
  link: WaitingLink;
  folded: boolean;
  readAt: number;
  locked: boolean;
  removing: boolean;
  send: LibraryLinks["send"];
  remove: LibraryLinks["waiting"]["remove"];
  undo: LibraryLinks["waiting"]["undoRemove"];
}>;

function RemovedActions({
  url,
  urlId,
  undo,
  button,
}: Readonly<{
  url: string;
  urlId: string;
  undo: RowProps["undo"];
  button: RefObject<HTMLButtonElement | null>;
}>) {
  const id = useId();

  return (
    <div className="wl-acts">
      <button
        ref={button}
        id={id}
        type="button"
        className="btn btn-quiet"
        aria-labelledby={`${id} ${urlId}`}
        onClick={() => {
          undo(url);
        }}
      >
        {UNDO_LABEL}
      </button>
    </div>
  );
}

function useSwappedFocus(removing: boolean) {
  const button = useRef<HTMLButtonElement>(null);
  const was = useRef(removing);

  useLayoutEffect(() => {
    if (was.current !== removing && document.activeElement === document.body) {
      button.current?.focus();
    }

    was.current = removing;
  }, [removing]);

  return button;
}

const WaitingRow = memo(function WaitingRow({
  link,
  folded,
  readAt,
  locked,
  removing,
  send,
  remove,
  undo,
}: RowProps) {
  const { url } = link;
  const id = useId();
  const [fix, setFix] = useState<"unused" | "open" | "closed">("unused");
  const fixButton = useRef<HTMLButtonElement>(null);

  const swapped = useSwappedFocus(removing);

  useFocusOnMount(fixButton, fix === "closed");

  const close = useCallback(() => {
    setFix("closed");
  }, []);

  const named = (action: string) => ({
    id: `${id}-${action}`,
    className: "btn btn-quiet",
    "aria-labelledby": `${id}-${action} ${id}-url`,
  });

  if (removing) {
    return (
      <li className="wl" hidden={folded}>
        <bdi id={`${id}-url`} className="wl-url">
          {shownUrl(url)}
        </bdi>
        <p className="wl-why">{WAITING_LINKS.removing}</p>
        <RemovedActions url={url} urlId={`${id}-url`} undo={undo} button={swapped} />
      </li>
    );
  }

  return (
    <li className="wl" hidden={folded}>
      <a id={`${id}-url`} className="wl-url" href={url} target="_blank" rel="noreferrer">
        <bdi>{shownUrl(url)}</bdi>
      </a>
      <p className="wl-why">{waitingLinkText(link, readAt)}</p>
      {fix === "open" ? (
        <FixForm url={url} locked={locked} send={send} close={close} />
      ) : (
        <div className="wl-acts">
          <button
            {...named("retry")}
            type="button"
            aria-disabled={locked || undefined}
            onClick={() => {
              if (!locked) send({ kind: "paste", url });
            }}
          >
            {RETRY_LABEL}
          </button>
          <button
            {...named("fix")}
            type="button"
            ref={fixButton}
            onClick={() => {
              setFix("open");
            }}
          >
            {WAITING_LINKS.fix}
          </button>
          <button
            {...named("remove")}
            ref={swapped}
            type="button"
            onClick={() => {
              remove(link);
            }}
          >
            {WAITING_LINKS.remove}
          </button>
        </div>
      )}
    </li>
  );
});

function useKeptFocus(field: LibraryLinks["paste"]["field"], count: number) {
  const heading = useRef<HTMLHeadingElement>(null);
  const held = useRef<"none" | "more" | "other">("none");
  const counted = useRef(count);

  useLayoutEffect(() => {
    const isLoaded = held.current === "more" && count > counted.current;

    counted.current = count;

    if (held.current === "none" || document.activeElement !== document.body) return;

    held.current = "none";
    if (!isLoaded) (heading.current ?? field.current)?.focus();
  });

  const handlers = {
    onFocus: ({ target }: Readonly<Pick<FocusEvent<HTMLElement>, "target">>) => {
      held.current = target.closest(".load-more") === null ? "other" : "more";
    },
    onBlur: ({ relatedTarget }: Readonly<Pick<FocusEvent, "relatedTarget">>) => {
      if (relatedTarget !== null || document.hasFocus()) held.current = "none";
    },
  };

  return { heading, handlers };
}

function useFold(count: number) {
  const { look } = useShell();
  const [whole, setWhole] = useState(false);
  const first = Math.min(count, look.narrow && count > 1 ? 0 : SHOWN_FIRST);
  const foldedLabel = first === 0 ? WAITING_LINKS.fold : WAITING_LINKS.foldMore;

  return {
    shown: whole ? count : first,
    label: count === first ? null : whole ? foldedLabel : unfoldLabel(first, count),
    whole,
    toggle: () => {
      setWhole(!whole);
    },
  };
}

function ListActions({
  several,
  fold: { shown, label, whole, toggle },
  listId,
  paste: { saving, sendFound },
  waiting: { everyUrl, loadingAll },
}: Readonly<{
  several: boolean;
  fold: Readonly<ReturnType<typeof useFold>>;
  listId: string;
  paste: LibraryLinks["paste"];
  waiting: LibraryLinks["waiting"];
}>) {
  const retries = shown > 0 && several;

  return retries || label !== null ? (
    <div className="wl-acts">
      {retries ? (
        <button
          type="button"
          className="btn"
          aria-disabled={saving || undefined}
          onClick={() => {
            sendFound(everyUrl);
          }}
        >
          {loadingAll ? WAITING_LINKS.loadingAll : WAITING_LINKS.retryAll}
        </button>
      ) : null}
      {label === null ? null : (
        <button
          type="button"
          className="btn btn-quiet"
          aria-expanded={whole}
          aria-controls={listId}
          onClick={toggle}
        >
          {label}
        </button>
      )}
    </div>
  ) : null;
}

export function WaitingLinks({ paste, waiting, send }: LibraryLinks) {
  const { links, count, next, more, removing, readAt, failed, reload, remove, undoRemove } =
    waiting;
  const headingId = useId();
  const listId = useId();
  const fold = useFold(count);
  const { heading, handlers } = useKeptFocus(paste.field, links.length);

  const { list, more: press } = useLoadMoreFocus<HTMLUListElement>(waiting.loadMore, {
    count: links.length,
    more: more === "reload-failed" ? "failed" : more,
    row: ".wl",
    link: ".wl-url",
  });

  if (count === 0 && !failed) return null;

  const pressed = links.filter(({ url }) => removing.has(url)).length;

  return (
    <section className="waiting" aria-labelledby={headingId} {...handlers}>
      <h2 ref={heading} id={headingId} className="wl-h" tabIndex={-1}>
        {WAITING_LINKS.heading}
      </h2>
      {failed ? (
        <div className="wl">
          <p className="wl-why">{WAITING_LINKS.unread}</p>
          <div className="wl-acts">
            <button type="button" className="btn btn-quiet" onClick={reload}>
              {RETRY_LABEL}
            </button>
          </div>
        </div>
      ) : null}
      <ul ref={list} role="list" id={listId} className="wl-list" hidden={fold.shown === 0}>
        {links.map((link, at) => (
          <WaitingRow
            key={link.url}
            link={link}
            folded={at >= fold.shown}
            readAt={readAt}
            locked={paste.saving}
            removing={removing.has(link.url)}
            send={send}
            remove={remove}
            undo={undoRemove}
          />
        ))}
      </ul>
      {fold.whole && next !== null && more !== "reload-failed" ? (
        <LoadMore
          more={more}
          failedText={WAITING_LINKS.unread}
          disabled={more === "loading"}
          loadMore={press}
        />
      ) : null}
      <ListActions
        several={count - pressed > 1}
        fold={fold}
        listId={listId}
        paste={paste}
        waiting={waiting}
      />
    </section>
  );
}
