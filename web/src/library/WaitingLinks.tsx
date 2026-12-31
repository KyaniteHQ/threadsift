import { memo, useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import type { FocusEvent, SubmitEvent } from "react";

import { shownUrl } from "../../../src/core/contract/link-place.ts";
import type { WaitingLink } from "../../../src/core/contract/waiting-contract.ts";
import { RETRY_LABEL } from "../base/text.ts";
import { useEscape, useFocusOnMount } from "../base/use-form.ts";
import type { useLibraryPaste } from "./use-library-paste.ts";
import { WAITING_LINKS, moreLabel, waitingLinkText } from "./waiting-text.ts";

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

  useFocusOnMount(field);
  useEscape(close, form);

  const submit = useCallback(
    (event: SubmitEvent<HTMLFormElement>) => {
      event.preventDefault();

      const typed = field.current?.value.trim() ?? "";

      if (!locked && typed !== "") send({ kind: "paste", url: typed, replaces: url });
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
        />
      </div>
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
  readAt: number;
  locked: boolean;
  send: LibraryLinks["send"];
  remove: LibraryLinks["waiting"]["remove"];
}>;

const WaitingRow = memo(function WaitingRow({ link, readAt, locked, send, remove }: RowProps) {
  const { url } = link;
  const id = useId();
  const [fix, setFix] = useState<"unused" | "open" | "closed">("unused");
  const fixButton = useRef<HTMLButtonElement>(null);

  useFocusOnMount(fixButton, fix === "closed");

  const close = useCallback(() => {
    setFix("closed");
  }, []);

  const named = (action: string) => ({
    id: `${id}-${action}`,
    className: "btn btn-quiet",
    "aria-labelledby": `${id}-${action} ${id}-url`,
  });

  return (
    <li className="wl">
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
            type="button"
            onClick={() => {
              void remove(url);
            }}
          >
            {WAITING_LINKS.remove}
          </button>
        </div>
      )}
    </li>
  );
});

function useKeptFocus(field: LibraryLinks["paste"]["field"]) {
  const heading = useRef<HTMLHeadingElement>(null);
  const held = useRef(false);

  useLayoutEffect(() => {
    if (!held.current || document.activeElement !== document.body) return;

    held.current = false;
    (heading.current ?? field.current)?.focus();
  });

  const handlers = {
    onFocus: () => {
      held.current = true;
    },
    onBlur: ({ relatedTarget }: Readonly<Pick<FocusEvent, "relatedTarget">>) => {
      held.current = relatedTarget === null && !document.hasFocus();
    },
  };

  return { heading, handlers };
}

export function WaitingLinks({ paste, waiting, send }: LibraryLinks) {
  const { links, readAt, failed, reload, remove } = waiting;
  const { saving, sendAll, field } = paste;
  const headingId = useId();
  const [whole, setWhole] = useState(false);
  const { heading, handlers } = useKeptFocus(field);

  if (links.length === 0 && !failed) return null;

  const shown = whole ? links : links.slice(0, SHOWN_FIRST);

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
      <ul role="list" className="wl-list">
        {shown.map((link) => (
          <WaitingRow
            key={link.url}
            link={link}
            readAt={readAt}
            locked={saving}
            send={send}
            remove={remove}
          />
        ))}
      </ul>
      {links.length < 2 ? null : (
        <div className="wl-acts">
          <button
            type="button"
            className="btn"
            aria-disabled={saving || undefined}
            onClick={() => {
              sendAll(links.map(({ url }) => url));
            }}
          >
            {WAITING_LINKS.retryAll}
          </button>
          {shown.length === links.length ? null : (
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() => {
                setWhole(true);
              }}
            >
              {moreLabel(links.length - shown.length)}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
