import { useCallback } from "react";
import type { ReactNode } from "react";

import { useNavigate } from "../base/navigate-context.ts";
import { useInternalLink } from "../base/routing.ts";

export function InternalLink({
  to,
  children,
  ...anchor
}: Readonly<{
  to: string;
  id?: string;
  className: string;
  title?: string;
  "aria-label"?: string | undefined;
  "aria-describedby"?: string | undefined;
  "aria-current"?: "page" | "true" | undefined;
  children: ReactNode;
}>) {
  const navigate = useNavigate();

  const follow = useInternalLink(
    useCallback(() => {
      navigate(to);
    }, [navigate, to]),
  );

  return (
    <a {...anchor} href={to} onClick={follow}>
      {children}
    </a>
  );
}
