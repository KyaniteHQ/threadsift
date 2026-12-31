import { READER_LOADING } from "./reader-text.ts";

const LINE_WIDTHS = ["w-full", "w-11/12", "w-full", "w-8/12"] as const;

export function ReaderGhost() {
  return (
    <div className="max-w-(--measure)" data-ghost>
      <output className="sr-only">{READER_LOADING}</output>
      <div aria-hidden="true" className="animate-ghost">
        <div className="h-8 w-6/12 bg-ghost" />
        {["points", "text"].map((block) => (
          <div key={block} className="mt-6 grid gap-3">
            {LINE_WIDTHS.map((width, at) => (
              <div key={`${block}-${String(at)}`} className={`h-5 bg-ghost ${width}`} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
