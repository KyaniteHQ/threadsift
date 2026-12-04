import { useCallback, useState } from "react";

import type { Item } from "../../src/core/contract/item-wire.ts";
import { useDemoMode } from "./database-context.ts";
import { fetchNote, offersFetchRetry, rejectsToken } from "./paste-card.ts";
import { PlaceLink } from "./PlaceLink.tsx";
import { MAKE_DIGEST } from "./reader-text.ts";
import { AlertRegion } from "./RetryRegions.tsx";
import { type NoticeKey, RETRY_LABEL, failureTitleOf, noticeLine } from "./text.ts";
import { useGuard } from "./use-form.ts";
import type { RetryOpened } from "./use-list-actions.ts";
import { WaitText } from "./WaitText.tsx";

function noteTextOf(item: Readonly<Item>): string | null {
  if (item.status === "failed") return failureTitleOf(item);

  if (rejectsToken(item)) return null;

  return fetchNote(item);
}

export function Note({
  item,
  text,
  withRetry,
  digest = false,
  tryAgain,
}: Readonly<{
  item: Item;
  text: string;
  withRetry: boolean;
  digest?: boolean;
  tryAgain: RetryOpened;
}>) {
  const [answer, setAnswer] = useState<NoticeKey | null>(null);
  const { guard } = useGuard();

  const retry = useCallback(() => {
    guard(async () => {
      setAnswer(null);
      const outcome = await tryAgain(item, digest);

      setAnswer(outcome?.kind === "notice" ? outcome.notice : null);
    });
  }, [guard, item, tryAgain, digest]);

  const demo = useDemoMode();
  if (demo && item.source === "x") return null;
  if (demo || !withRetry) return <p className="rd-note">{text}</p>;

  return (
    <div className="rd-orig">
      <p className="rd-note">{text}</p>
      <button type="button" className="btn btn-block" onClick={retry}>
        {digest ? MAKE_DIGEST : RETRY_LABEL}
      </button>
      <AlertRegion text={answer === null ? null : noticeLine(answer, "retry")} retry={null} />
    </div>
  );
}

export function CommentNote({
  item,
  note,
  needsProvider,
  digest,
  tryAgain,
}: Readonly<{
  item: Item;
  note: string | null;
  needsProvider: boolean;
  digest: boolean;
  tryAgain: RetryOpened;
}>) {
  return (
    <>
      {note === null ? null : digest ? (
        <Note item={item} text={note} withRetry digest tryAgain={tryAgain} />
      ) : (
        <p className="rd-note">{note}</p>
      )}
      {needsProvider ? <PlaceLink to="ai-settings" /> : null}
    </>
  );
}

export function HeadNote({ item, tryAgain }: Readonly<{ item: Item; tryAgain: RetryOpened }>) {
  const text = noteTextOf(item);

  return (
    <>
      {item.wait === null ? null : (
        <p className="rd-note">
          <WaitText wait={item.wait} />
        </p>
      )}
      {text === null ? null : (
        <Note
          item={item}
          text={text}
          withRetry={item.status === "failed" || offersFetchRetry(item)}
          tryAgain={tryAgain}
        />
      )}
    </>
  );
}
