import { createContext, use, type ReactNode } from "react";

import { isImageRouteOf } from "../../src/core/contract/file-keys.ts";
import type { XAttribution } from "../../src/core/contract/x-attribution.ts";
import { Icon } from "./Icon.tsx";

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
  readonly profiles: XAttribution | null | undefined;
}

export const XAttributionScope = createContext<Attribution | null>(null);

interface Byline {
  readonly originalLabel?: ReactNode;
  readonly author: string | null;
  readonly permalink: string;
  readonly postedAt: number | null;
}

export function XPostByline({ author, permalink, postedAt, originalLabel }: Readonly<Byline>) {
  const scope = use(XAttributionScope);
  if (scope === null) return null;
  const { itemId, profiles } = scope;
  const handle = author?.replace(/^@/u, "");
  const profile =
    handle !== undefined && profiles && Object.hasOwn(profiles, handle) ? profiles[handle] : null;
  const picture = profile?.picture;
  const date = postedAt === null ? null : new Date(postedAt).toISOString();
  return (
    <span className="x-byline">
      <span className="x-identity" data-projection-ignore="">
        {handle !== undefined && /^[a-zA-Z0-9_]+$/u.test(handle) ? (
          <a className="x-profile" href={`https://x.com/${handle}`}>
            <span className="x-avatar">
              {picture !== undefined && picture !== null && isImageRouteOf(picture, itemId) ? (
                <img src={picture} alt="" />
              ) : (
                <Icon name="person" className="ic" />
              )}
            </span>
            <span>
              {profile?.displayName !== undefined && profile.displayName !== null && (
                <strong>
                  <bdi>{profile.displayName}</bdi>
                </strong>
              )}
              <bdi>@{handle}</bdi>
            </span>
          </a>
        ) : null}
        <XLogo />
      </span>
      <span className="x-permalink">
        {originalLabel ??
          (date !== null && (
            <a href={permalink}>
              <time dateTime={date}>{date.slice(0, 16).replace("T", " ")} UTC</time>
            </a>
          ))}
        <a data-projection-ignore="" href={permalink}>
          View on X
        </a>
      </span>
    </span>
  );
}
