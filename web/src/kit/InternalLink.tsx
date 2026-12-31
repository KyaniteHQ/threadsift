import type { ReactNode } from "react";

import { useFollow } from "../base/use-follow.ts";

export function InternalLink({
  to,
  topic,
  children,
  ...anchor
}: Readonly<{
  to: string;
  topic?: number | "none";
  id?: string;
  className?: string;
  "aria-label"?: string | undefined;
  "aria-describedby"?: string | undefined;
  "aria-current"?: "page" | "true" | undefined;
  children: ReactNode;
}>) {
  return (
    <a {...anchor} data-topic={topic} href={to} onClick={useFollow(to)}>
      {children}
    </a>
  );
}
