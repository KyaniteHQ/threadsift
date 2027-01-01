import { createContext, use } from "react";

import { isImageRouteOf } from "../../../src/core/contract/file-keys.ts";
import { VIEW_ON_X, xStamp } from "../../../src/core/contract/reader-text.ts";
import type { XAttribution } from "../../../src/core/contract/x-attribution.ts";
import { StatusIdSchema, XHandle } from "../../../src/core/contract/x-wire.ts";
import { APP_LANGUAGE } from "../base/language.ts";
import { Icon } from "../kit/Icon.tsx";
import { Link } from "./ReaderLink.tsx";
import { useFailedPicture } from "./use-failed-picture.ts";
import type { QuoteLines } from "./x-quote-lines.ts";

function XLogo() {
  return (
    <svg aria-hidden="true" className="x-logo" viewBox="0 0 1200 1227">
      <path
        fill="currentColor"
        d="M714.163 519.284L1160.89 0H1055.03L667.137 450.887L357.328 0H0L468.492 681.821L0 1226.37H105.866L515.491 750.218L842.672 1226.37H1200L714.137 519.284H714.163ZM569.165 687.828L521.697 619.934L144.011 79.6944H306.615L611.412 515.685L658.88 583.579L1055.08 1150.3H892.476L569.165 687.854V687.828Z"
      />
    </svg>
  );
}

interface Attribution {
  readonly itemId: number;
  readonly profiles: XAttribution | null;
  readonly quotes: QuoteLines;
}

export const XAttributionScope = createContext<Attribution | null>(null);

function Avatar({ picture }: Readonly<{ picture: string | null }>) {
  const { failed, fail } = useFailedPicture();
  return (
    <span className="x-avatar">
      {picture !== null && !failed ? (
        <img src={picture} alt="" onError={fail} />
      ) : (
        <Icon name="person" className="ic" />
      )}
    </span>
  );
}
interface Byline {
  readonly author: string | null;
  readonly statusId: string | null;
  readonly postedAt: number | null;
  readonly text: string;
}

function PostLinks({ postedAt, statusId }: Readonly<Pick<Byline, "postedAt" | "statusId">>) {
  const stamp = xStamp(postedAt);
  const permalink = StatusIdSchema.safeParse(statusId).success
    ? `https://x.com/i/status/${statusId}`
    : null;
  if (permalink === null) return null;
  return (
    <span className="x-permalink" lang={APP_LANGUAGE}>
      {stamp && (
        <Link href={permalink}>
          <time dateTime={stamp.iso}>{stamp.label}</time>
        </Link>
      )}
      <Link href={permalink}>{VIEW_ON_X}</Link>
    </span>
  );
}

export function XPostByline({ author, statusId, postedAt, text }: Readonly<Byline>) {
  const scope = use(XAttributionScope);
  const parsed = XHandle.safeParse(author);
  const handle = parsed.success ? parsed.data : null;
  const key = handle?.toLowerCase();
  const profiles = scope?.profiles;
  const profile =
    key !== undefined && profiles && Object.hasOwn(profiles, key) ? profiles[key] : null;
  const picture =
    scope && profile && profile.picture !== null && isImageRouteOf(profile.picture, scope.itemId)
      ? profile.picture
      : null;
  return (
    <span className="x-byline" data-projection-ignore="">
      <span className="x-identity">
        {handle !== null && (
          <span dir="auto">
            <span hidden>{text}</span>
            <Link className="x-profile" href={`https://x.com/${handle}`}>
              <Avatar key={picture} picture={picture} />
              <span>
                {profile && profile.displayName !== null && (
                  <strong>
                    <bdi>{profile.displayName}</bdi>
                  </strong>
                )}
                <bdi>@{handle}</bdi>
              </span>
            </Link>
          </span>
        )}
        <XLogo />
      </span>
      <PostLinks postedAt={postedAt} statusId={statusId} />
    </span>
  );
}
