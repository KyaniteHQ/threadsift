import { STYLE } from "../../design/system/settings-table.ts";
import { LookNotes } from "./LookNotes.tsx";
import { choiceOf, describedBy, inputIdOf, TileInput } from "./SettingsRows.tsx";
import type { ChoiceProps } from "./SettingsRows.tsx";
import { STYLE_PICTURES } from "./style-pictures.ts";
import type { Look } from "./use-root.ts";

function StylePicture({ choice, picture }: Readonly<{ choice: ChoiceProps; picture: string }>) {
  return (
    <label
      className="group relative grid cursor-pointer content-start gap-s3 has-focus-visible:outline-2 has-focus-visible:outline-offset-8 has-focus-visible:outline-acc-ink"
      htmlFor={inputIdOf(choice)}
    >
      <TileInput {...choice} />
      <img
        className="block h-auto w-full rounded-[min(var(--r3),12px)] outline outline-line group-has-checked:outline-3 group-has-checked:outline-offset-3 group-has-checked:outline-acc-ink"
        src={picture}
        alt=""
        loading="lazy"
        width={640}
        height={400}
      />
      <span className="justify-self-start text-body underline-offset-[0.42em] decoration-(length:--current-w) group-has-checked:underline">
        {choice.option.label}
      </span>
    </label>
  );
}

export function StylePictures({ look, labelId }: Readonly<{ look: Look; labelId: string }>) {
  return (
    <div>
      <span id={labelId} className="vh">
        {STYLE.label}
      </span>
      <div
        role="radiogroup"
        className="grid grid-cols-3 gap-x-s5 gap-y-s5 medium:grid-cols-2"
        aria-labelledby={labelId}
        aria-describedby={describedBy({ row: STYLE, look, labelId })}
      >
        {STYLE.options.map((option) => (
          <StylePicture
            key={option.id}
            choice={choiceOf(look, STYLE, option, labelId)}
            picture={STYLE_PICTURES[option.id]}
          />
        ))}
      </div>
      <LookNotes row={STYLE} look={look} labelId={labelId} />
    </div>
  );
}
