import { inputIdOf } from "./look-row.ts";
import type { ChoiceProps } from "./look-row.ts";
import { STYLE_PICTURES } from "./style-pictures.ts";
import { StyleGroup, StyleInput } from "./StyleGroup.tsx";
import type { Look } from "./use-root.ts";

function StylePicture({ choice, picture }: Readonly<{ choice: ChoiceProps; picture: string }>) {
  return (
    <label
      className="group relative grid cursor-pointer content-start gap-s3 has-focus-visible:outline-2 has-focus-visible:outline-offset-8 has-focus-visible:outline-acc-ink"
      htmlFor={inputIdOf(choice)}
    >
      <StyleInput {...choice} />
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

function drawPicture(choice: ChoiceProps, id: keyof typeof STYLE_PICTURES) {
  return <StylePicture key={id} choice={choice} picture={STYLE_PICTURES[id]} />;
}

export function StylePictures({ look, labelId }: Readonly<{ look: Look; labelId: string }>) {
  return (
    <StyleGroup
      look={look}
      labelId={labelId}
      labelClass="vh"
      className="grid grid-cols-4 gap-x-s5 gap-y-s5 medium:grid-cols-2"
      draw={drawPicture}
    />
  );
}
