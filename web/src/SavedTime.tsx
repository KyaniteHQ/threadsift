import { postedLabel } from "./reader-text.ts";
import { savedLabel } from "./saved-label.ts";

function Stamp({ at, text }: Readonly<{ at: number; text: string }>) {
  return (
    <time className="it-date" dateTime={new Date(at).toISOString()}>
      {text}
    </time>
  );
}

export function SavedTime({ savedAt, now }: Readonly<{ savedAt: number; now: number }>) {
  return <Stamp at={savedAt} text={savedLabel(savedAt, now)} />;
}

export function PostedTime({ postedAt, now }: Readonly<{ postedAt: number; now: number }>) {
  return <Stamp at={postedAt} text={postedLabel(postedAt, now)} />;
}
