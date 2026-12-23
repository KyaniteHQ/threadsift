import { useId } from "react";

import { filled } from "./filled.ts";
import { Icon } from "./Icon.tsx";
import { SETTINGS_PAGE } from "./settings-text.ts";
import { Tooltip } from "./Tooltip.tsx";

export function HelpTip({
  id,
  name,
  text,
}: Readonly<{ id?: string | undefined; name: string; text: string }>) {
  const ownId = useId();
  const textId = id ?? ownId;

  return (
    <>
      <Tooltip text={text} help>
        <button
          type="button"
          className="-my-s2 inline-grid min-h-target min-w-target cursor-pointer place-items-center border-0 bg-transparent p-0 text-muted hover:text-text"
          aria-label={filled(SETTINGS_PAGE.about, { name })}
          aria-describedby={textId}
        >
          <Icon name="info" className="ic" />
        </button>
      </Tooltip>
      <span id={textId} className="vh">
        {text}
      </span>
    </>
  );
}
