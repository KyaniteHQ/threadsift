import type { ReactNode } from "react";

import { useSilenced } from "../base/setting-context.ts";
import { PROBLEM_CLASS } from "./form-class.ts";

const ALERT_CLASS = `${PROBLEM_CLASS} empty:absolute`;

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

export function Alert({ text, id }: Readonly<{ text: string | null; id?: string }>) {
  const silenced = useSilenced(text);

  return (
    <AssertiveNote id={id} className={ALERT_CLASS} silenced={silenced}>
      {text}
    </AssertiveNote>
  );
}
