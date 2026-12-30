import type { ComponentProps } from "react";

import { CHOOSE_FILE } from "../base/text.ts";
import { Icon } from "../kit/Icon.tsx";
import { Tooltip } from "../kit/Tooltip.tsx";
import { useFilePicker } from "../kit/use-file-picker.ts";

export function FileButton({
  text,
  locked,
  choose,
}: Readonly<{ text: boolean; locked: boolean; choose: Parameters<typeof useFilePicker>[0] }>) {
  const { picker, open, read } = useFilePicker(choose, !locked);
  const button: ComponentProps<"button"> = {
    onClick: open,
    "aria-disabled": locked || undefined,
  };

  return (
    <>
      {text ? (
        <button {...button} type="button" className="btn btn-quiet">
          {CHOOSE_FILE}
        </button>
      ) : (
        <Tooltip text={CHOOSE_FILE}>
          <button
            {...button}
            type="button"
            className="btn btn-plain btn-icon"
            aria-label={CHOOSE_FILE}
          >
            <Icon name="article" className="ic" />
          </button>
        </Tooltip>
      )}
      <input
        ref={picker}
        type="file"
        hidden
        accept=".csv,.txt,.html,.htm,text/csv,text/plain,text/html"
        tabIndex={-1}
        onChange={read}
      />
    </>
  );
}
