import type { ReactNode } from "react";

export function AssertiveNote({
  as: Tag = "p",
  children,
  className,
  id,
}: Readonly<{
  as?: "p" | "div";
  children: ReactNode;
  className?: string | undefined;
  id?: string;
}>) {
  return (
    <Tag id={id} className={className} role="alert" aria-live="assertive" aria-atomic="true">
      {children}
    </Tag>
  );
}

export function Alert({ text }: Readonly<{ text: string | null }>) {
  return <AssertiveNote className="fld-err">{text}</AssertiveNote>;
}
