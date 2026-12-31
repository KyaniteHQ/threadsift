import { useVisitor } from "../data/database-context.ts";
import { MARKED_CLASS } from "../kit/text-class.ts";
import type { PartProps } from "./MarkdownTree.tsx";

export function Mark({
  children,
  "data-highlights": highlights,
}: Pick<PartProps, "children" | "data-highlights">) {
  const pressed = !useVisitor();

  return (
    <mark
      className={pressed ? `cursor-pointer ${MARKED_CLASS}` : MARKED_CLASS}
      data-highlights={highlights}
      tabIndex={-1}
    >
      {children}
    </mark>
  );
}
