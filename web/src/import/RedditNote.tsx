import type { RedditAccountView } from "../../../src/core/contract/reddit-account-contract.ts";
import { settingPath } from "../base/address.ts";
import { IMPORT, redditNoteLabel } from "../data/import-text.ts";
import { unusedAccountText } from "../data/reddit-account-text.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { redditLinkCount } from "./use-reddit-note.ts";

function noteText(
  view: Readonly<RedditAccountView>,
  count: number,
  finished: boolean,
): string | null {
  switch (view.state) {
    case "connected":
      return redditNoteLabel(count, finished);
    case "no-sealing-key":
      return null;
    case "none":
    case "expired":
    case "unreadable":
      return unusedAccountText(view.state, view.readPath);
    default: {
      const exhaustive: never = view;

      return exhaustive;
    }
  }
}

export function RedditNote({
  view,
  links,
  finished,
}: Readonly<{ view: RedditAccountView | null; links: ReadonlyArray<string>; finished: boolean }>) {
  const count = redditLinkCount(links);

  if (view === null || count === 0) return null;

  const text = noteText(view, count, finished);

  if (text === null) return null;

  return (
    <div className="imp-notice">
      <p>{text}</p>
      {view.state === "connected" ? null : (
        <InternalLink className="fl-link" to={settingPath("reddit")}>
          {IMPORT.redditSettingsLink}
        </InternalLink>
      )}
    </div>
  );
}
