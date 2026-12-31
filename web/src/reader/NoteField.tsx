import { useCallback } from "react";
import type { ChangeEvent, ComponentProps, RefObject } from "react";

import { NOTE_FIELD_CLASS } from "./reader-class.ts";
import type { useNote } from "./use-note.ts";

export function NoteField({
  note: { draft, pending, edit },
  fieldRef,
  ...props
}: Readonly<{
  note: ReturnType<typeof useNote>;
  fieldRef: RefObject<HTMLTextAreaElement | null>;
}> &
  Pick<ComponentProps<"textarea">, "id" | "aria-labelledby" | "placeholder" | "onKeyDown">) {
  const change = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>) => {
      edit(event.currentTarget.value);
    },
    [edit],
  );

  return (
    <textarea
      ref={fieldRef}
      className={NOTE_FIELD_CLASS}
      dir="auto"
      rows={3}
      value={draft}
      readOnly={pending}
      onChange={change}
      {...props}
    />
  );
}
