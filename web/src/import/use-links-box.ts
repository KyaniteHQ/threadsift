import { useCallback } from "react";
import type { ChangeEvent, CompositionEventHandler } from "react";

import { splitLines } from "../../../src/core/contract/format.ts";
import { boxOf } from "./use-import-input.ts";
import type { ImportInput } from "./use-import-input.ts";

const RESTORED_WHOLE: ReadonlySet<string> = new Set([
  "insertFromPaste",
  "insertFromDrop",
  "historyUndo",
  "historyRedo",
]);

function caretLine(value: string, caret: number): number {
  return splitLines(value.slice(0, caret)).length;
}

export function useLinksBox({ edit }: ImportInput) {
  const onChange = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>) => {
      const { nativeEvent, target } = event;
      const { value, selectionStart } = target;

      if (nativeEvent instanceof InputEvent && nativeEvent.isComposing) {
        edit((current) => ({ ...current, composing: value }));

        return;
      }

      const whole = nativeEvent instanceof InputEvent && RESTORED_WHOLE.has(nativeEvent.inputType);

      edit(() => boxOf(value, whole ? null : caretLine(value, selectionStart)));
    },
    [edit],
  );

  const onCompositionEnd = useCallback<CompositionEventHandler<HTMLTextAreaElement>>(
    (event) => {
      const { value, selectionStart } = event.currentTarget;

      edit(() => boxOf(value, caretLine(value, selectionStart)));
    },
    [edit],
  );

  return { onChange, onCompositionEnd };
}
