import { useCallback } from "react";
import type { ReactNode } from "react";

import { STYLE } from "../../design/system/settings-table.ts";
import { choiceOf, describedBy, focusKeyOf, inputIdOf } from "./look-row.ts";
import type { ChoiceProps } from "./look-row.ts";
import { LookNotes } from "./LookNotes.tsx";
import type { Look } from "./use-root.ts";

export function StyleInput(choice: ChoiceProps) {
  const { row, option, name, checked, choose } = choice;

  const pick = useCallback(() => {
    choose(row.key, option.id);
  }, [choose, row.key, option.id]);

  return (
    <input
      id={inputIdOf(choice)}
      data-focus-key={focusKeyOf(choice)}
      type="radio"
      className="st-in"
      name={name}
      value={option.id}
      checked={checked}
      aria-label={option.label}
      onChange={pick}
    />
  );
}

type StyleOption = (typeof STYLE.options)[number];

export function StyleGroup({
  look,
  labelId,
  labelClass,
  className,
  draw,
}: Readonly<{
  look: Look;
  labelId: string;
  labelClass: string;
  className: string;
  draw: (choice: ChoiceProps, id: StyleOption["id"]) => ReactNode;
}>) {
  return (
    <div>
      <span id={labelId} className={labelClass}>
        {STYLE.label}
      </span>
      <div
        role="radiogroup"
        className={className}
        aria-labelledby={labelId}
        aria-describedby={describedBy({ row: STYLE, look, labelId })}
      >
        {STYLE.options.map((option) => draw(choiceOf(look, STYLE, option, labelId), option.id))}
      </div>
      <LookNotes row={STYLE} look={look} labelId={labelId} />
    </div>
  );
}
