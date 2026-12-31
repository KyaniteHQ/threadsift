import { createContext, use } from "react";

import { isImageRouteOf } from "../../../src/core/contract/file-keys.ts";
import { VIEW_ON_X } from "../../../src/core/contract/reader-text.ts";
import type { XAttribution } from "../../../src/core/contract/x-attribution.ts";
import { StatusIdSchema, XHandle } from "../../../src/core/contract/x-wire.ts";
import { DAY_WITH_YEAR, isDate } from "../base/saved-label.ts";
import { useFailedPicture } from "../kit/use-failed-picture.ts";
import { Link } from "./ReaderLink.tsx";
import type { QuoteLines } from "./x-quote-lines.ts";

function XLogo() {
  return (
    <svg aria-hidden="true" className="size-4 shrink-0" viewBox="0 0 1200 1227">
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

function Portrait({ picture }: Readonly<{ picture: string }>) {
  const { failed, fail } = useFailedPicture();
  return failed ? null : (
    <img
      className="size-8 shrink-0 rounded-full bg-ghost object-cover"
      src={picture}
      alt=""
      onError={fail}
    />
  );
}

interface Byline {
  readonly author: string | null;
  readonly statusId: string | null;
  readonly postedAt: number | null;
  readonly text: string;
}

const PERMALINK_CLASS =
  "inline-flex min-h-11 items-center text-muted underline-offset-4 hover:text-text hover:underline";

function PostLinks({ postedAt, statusId }: Readonly<Pick<Byline, "postedAt" | "statusId">>) {
  const permalink = StatusIdSchema.safeParse(statusId).success
    ? `https://x.com/i/status/${statusId}`
    : null;
  if (permalink === null) return null;
  return (
    <>
      {isDate(postedAt) ? (
        <Link className={PERMALINK_CLASS} href={permalink}>
          <time dateTime={new Date(postedAt).toISOString()}>{DAY_WITH_YEAR.format(postedAt)}</time>
        </Link>
      ) : null}
      <Link className={PERMALINK_CLASS} href={permalink}>
        {VIEW_ON_X}
      </Link>
    </>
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
    <span className="flex items-center gap-3 font-ui text-meta" data-projection-ignore="">
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
        {handle !== null && (
          <span dir="auto">
            <span hidden>{text}</span>
            <Link
              className="inline-flex min-h-11 items-center gap-2 no-underline underline-offset-4 hover:underline"
              href={`https://x.com/${handle}`}
            >
              {picture === null ? null : <Portrait key={picture} picture={picture} />}
              <span className="flex min-w-0 flex-wrap gap-x-1.5 wrap-anywhere">
                {profile && profile.displayName !== null && (
                  <strong className="font-ctl">
                    <bdi>{profile.displayName}</bdi>
                  </strong>
                )}
                <bdi>@{handle}</bdi>
              </span>
            </Link>
          </span>
        )}
        <PostLinks postedAt={postedAt} statusId={statusId} />
      </span>
      <XLogo />
    </span>
  );
}
