import { TEXT_BUTTON_CLASS } from "../kit/button-class.ts";
import { highlightIds } from "./highlight-ids.ts";
import { useOpenOnReveal } from "./highlights-context.ts";
import { Mark } from "./Mark.tsx";
import { FOLD_HIDE, codeName, foldShowLabel } from "./reader-text.ts";
import { Wide } from "./Wide.tsx";

const FOLD_OVER_LINES = 16;

const CODE_CLASS = "bg-tint p-4 font-code text-body leading-ui";

const FOLDED_CLASS = `${CODE_CLASS} max-h-[16lh] overflow-y-hidden mask-b-from-70%`;

export interface CodePart {
  readonly key: number;
  readonly text: string;
  readonly highlights: string | null;
}

function idsOf(parts: ReadonlyArray<CodePart>): ReadonlyArray<number> {
  return parts.flatMap(({ highlights }) => (highlights === null ? [] : highlightIds(highlights)));
}

export function CodeParts({ parts }: Readonly<{ parts: ReadonlyArray<CodePart> }>) {
  return parts.map(({ key, text, highlights }) =>
    highlights === null ? (
      text
    ) : (
      <Mark key={key} data-highlights={highlights}>
        {text}
      </Mark>
    ),
  );
}

export function CodeBlock({ parts }: Readonly<{ parts: ReadonlyArray<CodePart> }>) {
  const [open, setOpen] = useOpenOnReveal(({ id }) => id !== null && idsOf(parts).includes(id));

  const lines = parts
    .map(({ text }) => text)
    .join("")
    .split("\n").length;

  const folds = lines > FOLD_OVER_LINES;

  function toggle(): void {
    setOpen((now) => !now);
  }

  return (
    <div className="font-ui">
      <Wide name={codeName(lines)} className={folds && !open ? FOLDED_CLASS : CODE_CLASS}>
        <pre className="w-fit">
          <code className="font-code">
            <CodeParts parts={parts} />
          </code>
        </pre>
      </Wide>
      {folds ? (
        <button type="button" className={TEXT_BUTTON_CLASS} aria-expanded={open} onClick={toggle}>
          {open ? FOLD_HIDE : foldShowLabel(lines)}
        </button>
      ) : null}
    </div>
  );
}
