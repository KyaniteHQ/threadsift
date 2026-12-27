import type { PartProps } from "./MarkdownTree.tsx";

export function Mark({
  children,
  "data-highlights": highlights,
}: Pick<PartProps, "children" | "data-highlights">) {
  return (
    <mark data-highlights={highlights} tabIndex={-1}>
      {children}
    </mark>
  );
}
