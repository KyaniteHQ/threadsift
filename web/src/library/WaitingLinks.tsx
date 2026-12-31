import { memo, useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import type { FocusEvent, SubmitEvent } from "react";

import { shownUrl } from "../../../src/core/contract/link-place.ts";
import type { WaitingLink } from "../../../src/core/contract/waiting-contract.ts";
import { RETRY_LABEL } from "../base/text.ts";
import { useEscape, useFocusOnMount } from "../base/use-form.ts";
import { NOTICE_LINE_CLASS } from "../frame/layout-class.ts";
import {
  ACTIONS_CLASS,
  MAIN_BUTTON_CLASS,
  PLAIN_BUTTON_CLASS,
  TEXT_BUTTON_CLASS,
} from "../kit/button-class.ts";
import { ConfirmAction } from "../kit/ConfirmAction.tsx";
import { FIELD_CLASS, LABEL_CLASS } from "../kit/field-class.ts";
import { useInlineForm } from "../kit/use-inline-form.ts";
import type { LibraryLinks } from "./use-library-paste.ts";
import { WAITING_LINKS, headingOf, waitingLinkText } from "./waiting-text.ts";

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
    <form
      ref={form}
      className="flex flex-wrap items-end gap-2 pt-1 pb-3"
      noValidate
      onSubmit={submit}
    >
      <div className="grid min-w-0 flex-1 basis-full gap-1 md:basis-field">
        <label className={LABEL_CLASS} htmlFor={id}>
          {WAITING_LINKS.address}
        </label>
        <input
          ref={field}
          id={id}
          className={FIELD_CLASS}
          type="text"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          defaultValue={url}
        />
      </div>
      <button type="submit" className={MAIN_BUTTON_CLASS} aria-disabled={locked || undefined}>
        {WAITING_LINKS.save}
      </button>
      <button type="button" className={PLAIN_BUTTON_CLASS} onClick={close}>
        {WAITING_LINKS.cancel}
      </button>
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
  const fix = useInlineForm();
  const removeIt = useCallback(() => remove(url), [remove, url]);

  const named = (action: string) => ({
    id: `${id}-${action}`,
    className: TEXT_BUTTON_CLASS,
    "aria-labelledby": `${id}-${action} ${id}-url`,
  });

  return (
    <li className="border-t border-line py-2 first:border-t-0">
      {fix.shown ? (
        <FixForm url={url} locked={locked} send={send} close={fix.close} />
      ) : (
        <a
          id={`${id}-url`}
          className="relative -my-3 inline-block min-w-11 py-3 text-body font-ctl wrap-anywhere underline-offset-4 hover:underline"
          href={url}
          target="_blank"
          rel="noreferrer"
        >
          <bdi>{shownUrl(url)}</bdi>
        </a>
      )}
      <p className="text-meta">{waitingLinkText(link, readAt)}</p>
      {fix.shown ? null : (
        <div className={ACTIONS_CLASS}>
          <button {...named("fix")} type="button" ref={fix.opener} onClick={fix.show}>
            {WAITING_LINKS.fix}
          </button>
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
          <ConfirmAction
            label={WAITING_LINKS.remove}
            about={`${id}-url`}
            question={WAITING_LINKS.asksRemove}
            busyLabel={WAITING_LINKS.removing}
            failure={WAITING_LINKS.notRemoved}
            act={removeIt}
          />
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

export function WaitingLinks({
  links: { paste, waiting, send },
  asked,
}: Readonly<{ links: LibraryLinks; asked: boolean }>) {
  const { links, readAt, failed, reload, remove } = waiting;
  const { saving, sendAll, field } = paste;
  const id = useId();
  const [open, setOpen] = useState(asked);
  const [answered, setAnswered] = useState(asked);
  const { heading, handlers } = useKeptFocus(field);

  if (answered !== asked) {
    setAnswered(asked);
    if (asked) setOpen(true);
  }

  if (links.length === 0 && !failed) return null;

  return (
    <section aria-labelledby={`${id}-heading`} {...handlers}>
      <div className={NOTICE_LINE_CLASS}>
        <h2
          ref={heading}
          id={`${id}-heading`}
          className="text-body font-ctl outline-none"
          tabIndex={-1}
        >
          {failed ? WAITING_LINKS.unread : headingOf(links.length)}
        </h2>
        {failed ? (
          <button type="button" className={TEXT_BUTTON_CLASS} onClick={reload}>
            {RETRY_LABEL}
          </button>
        ) : (
          <button
            type="button"
            id={`${id}-show`}
            className={TEXT_BUTTON_CLASS}
            aria-labelledby={`${id}-show ${id}-heading`}
            aria-expanded={open}
            onClick={() => {
              setOpen(!open);
            }}
          >
            {open ? WAITING_LINKS.hide : WAITING_LINKS.show}
          </button>
        )}
      </div>
      {open ? (
        <ul role="list">
          {links.map((link) => (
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
      ) : null}
      {open && links.length > 1 ? (
        <div className="border-t border-line pt-1">
          <button
            type="button"
            className={TEXT_BUTTON_CLASS}
            aria-disabled={saving || undefined}
            onClick={() => {
              sendAll(links.map(({ url }) => url));
            }}
          >
            {WAITING_LINKS.retryAll}
          </button>
        </div>
      ) : null}
    </section>
  );
}
