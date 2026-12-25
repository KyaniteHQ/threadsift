import type { ReactNode } from "react";

import { useSilenced } from "../base/setting-context.ts";

export function AssertiveNote({
  as: Tag = "p",
  children,
  className,
  id,
  silenced = false,
}: Readonly<{
  as?: "p" | "div";
  children: ReactNode;
  className?: string | undefined;
  id?: string | undefined;
  silenced?: boolean;
}>) {
  return (
    <Tag
      id={id}
      className={className}
      role={silenced ? undefined : "alert"}
      aria-live={silenced ? undefined : "assertive"}
      aria-atomic="true"
    >
      {children}
    </Tag>
  );
}

export function Alert({
  text,
  id,
  className = "fld-err",
}: Readonly<{ text: string | null; id?: string; className?: string }>) {
  const silenced = useSilenced(text);

  return (
    <AssertiveNote id={id} className={className} silenced={silenced}>
      {text}
    </AssertiveNote>
  );
}
