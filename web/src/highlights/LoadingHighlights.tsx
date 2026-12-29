import { useShell } from "../frame/shell-context.ts";

const PLACES = [0, 1, 2, 3, 4, 5] as const;

function Picture() {
  return useShell().look.settings.images === "on" ? <span className="it-pic" /> : null;
}

export function LoadingHighlights() {
  return (
    <ol className="hp-list bones" aria-hidden="true">
      {PLACES.map((at) => (
        <li key={at} className="hp-group" data-topic="none">
          <p className="hp-quote">
            <i />
            <i />
            <i />
          </p>
          <div className="hp-from">
            <Picture />
            <p className="hp-item">
              <i />
              <i />
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
