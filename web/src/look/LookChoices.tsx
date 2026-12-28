import { useCallback } from "react";

import { LOOK_ROWS, STYLE, THEME } from "../../../design/system/settings-table.ts";
import { RESET_LABEL, RESET_NOTE } from "../base/text.ts";
import { HelpTip } from "../kit/HelpTip.tsx";
import { RadioChoice } from "../kit/RadioChoice.tsx";
import { Choices } from "../kit/SettingParts.tsx";
import { QUIET_BUTTON } from "../kit/SwapButton.tsx";
import { choiceOf, describedBy, focusKeyOf, inputIdOf } from "./look-row.ts";
import type { ChoiceProps, RowProps } from "./look-row.ts";
import type { Look } from "./look.ts";
import { LookNotes } from "./LookNotes.tsx";

function LookChoice(choice: ChoiceProps) {
  const { choose, row, option, name, checked } = choice;

  const pick = useCallback(
    (id: string) => {
      choose(row.key, id);
    },
    [choose, row.key],
  );

  return (
    <RadioChoice
      id={inputIdOf(choice)}
      name={name}
      value={option.id}
      label={option.label}
      checked={checked}
      inputValue={option.id}
      focusKey={focusKeyOf(choice)}
      pick={pick}
    />
  );
}

function LookRow(props: RowProps) {
  const { row, look, labelId } = props;

  return (
    <div className="grid grid-cols-[min(6em,40%)_minmax(0,1fr)] items-baseline gap-x-s4 text-body phone:gap-x-s3">
      <span id={labelId}>{row.label}</span>
      <Choices labelledBy={labelId} describedBy={describedBy(props)}>
        {row.options.map((option) => (
          <LookChoice key={option.id} {...choiceOf(look, row, option, labelId)} />
        ))}
      </Choices>
      <div className={row === THEME ? "col-start-2 min-h-[1lh] text-meta" : "col-start-2"}>
        <LookNotes {...props} />
      </div>
    </div>
  );
}

export function LookChoices({ look, idBase }: Readonly<{ look: Look; idBase: string }>) {
  return (
    <div className="flex flex-col gap-s2">
      {LOOK_ROWS.filter((row) => row !== STYLE).map((row) => (
        <LookRow key={row.key} row={row} look={look} labelId={`${idBase}-${row.key}`} />
      ))}
    </div>
  );
}

export function ResetLook({ look, idBase }: Readonly<{ look: Look; idBase: string }>) {
  const noteId = `${idBase}-reset-note`;

  return (
    <div className="flex items-center">
      <button
        type="button"
        className={QUIET_BUTTON}
        data-focus-key="reset"
        aria-describedby={noteId}
        onClick={look.reset}
      >
        {RESET_LABEL}
      </button>
      <HelpTip id={noteId} name={RESET_LABEL} text={RESET_NOTE} />
    </div>
  );
}
