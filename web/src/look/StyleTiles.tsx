import { useCallback, useEffect } from "react";

import { loadFaces } from "../../../design/system/font-faces.ts";
import { STYLE } from "../../../design/system/settings-table.ts";
import { LOOK_MARK } from "../base/text.ts";
import { inputIdOf } from "./look-row.ts";
import type { ChoiceProps } from "./look-row.ts";
import type { Look } from "./look.ts";
import { StyleGroup, StyleInput } from "./StyleGroup.tsx";

function StyleTile({ choice, theme }: Readonly<{ choice: ChoiceProps; theme: string }>) {
  const { option } = choice;

  return (
    <label
      className="st-tile"
      htmlFor={inputIdOf(choice)}
      data-style={option.id}
      data-theme={theme}
    >
      <StyleInput {...choice} />
      <span className="st-letter" aria-hidden="true">
        {LOOK_MARK}
      </span>
      <span>{option.label}</span>
    </label>
  );
}

export function StyleTiles({ look, labelId }: Readonly<{ look: Look; labelId: string }>) {
  const { theme } = look.settings;

  useEffect(() => {
    for (const { id } of STYLE.options) void loadFaces(id);
  }, []);

  const draw = useCallback(
    (choice: ChoiceProps) => <StyleTile key={choice.option.id} choice={choice} theme={theme} />,
    [theme],
  );

  return (
    <StyleGroup
      look={look}
      labelId={labelId}
      labelClass="mb-s2 block text-body"
      className="st-tiles"
      draw={draw}
    />
  );
}
