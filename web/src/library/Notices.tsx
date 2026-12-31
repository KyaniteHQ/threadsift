import { useId } from "react";

import type { DismissNotice, LibraryNotice } from "../../../src/core/contract/notice-contract.ts";
import { useGuard } from "../base/use-form.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { NOTICE_TEXT, noticeLineOf } from "./notice-text.ts";

type Dismiss = (notice: DismissNotice) => Promise<void>;

function Notice({
  shown,
  now,
  dismiss,
}: Readonly<{ shown: LibraryNotice; now: number; dismiss: Dismiss }>) {
  const id = useId();
  const { guard, busy } = useGuard();
  const line = noticeLineOf(shown, now);

  return (
    <div className="notice">
      <p id={`${id}-line`}>
        {line.text}
        {line.link === null ? null : (
          <>
            {" "}
            <InternalLink className="services-link" to={line.link.to}>
              {line.link.label}
            </InternalLink>
          </>
        )}
      </p>
      {"at" in shown ? (
        <button
          id={`${id}-dismiss`}
          aria-labelledby={`${id}-dismiss ${id}-line`}
          type="button"
          className="btn btn-quiet"
          aria-disabled={busy || undefined}
          onClick={({ currentTarget }) => {
            const page = currentTarget.closest("main");

            guard(async () => {
              await dismiss(shown);
              page?.focus({ preventScroll: true });
            });
          }}
        >
          {NOTICE_TEXT.dismiss}
        </button>
      ) : null}
    </div>
  );
}

export function Notices({
  notices,
  now,
  dismiss,
}: Readonly<{ notices: ReadonlyArray<LibraryNotice>; now: number; dismiss: Dismiss }>) {
  if (notices.length === 0) return null;

  return (
    <div className="notices">
      {notices.map((shown) => (
        <Notice
          key={
            "id" in shown
              ? `${shown.notice}-${String(shown.id)}`
              : "key" in shown
                ? shown.key
                : shown.notice
          }
          shown={shown}
          now={now}
          dismiss={dismiss}
        />
      ))}
    </div>
  );
}
