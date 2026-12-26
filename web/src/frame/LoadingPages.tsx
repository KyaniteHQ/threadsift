import { useShell } from "./shell-context.ts";
import { stylePartsOf } from "./style-parts.ts";

const PLACES = [0, 1, 2, 3, 4, 5] as const;

const LINES = [0, 1, 2] as const;

function Picture() {
  return useShell().look.settings.images === "on" ? <span className="it-pic" /> : null;
}

export function LoadingIndex() {
  const { indexPictures } = stylePartsOf(useShell().look);

  return (
    <ol className="ix-list bones" data-pictures={indexPictures || undefined} aria-hidden="true">
      {PLACES.map((at) => (
        <li key={at} className="rl-row ix-row">
          <p className="ix-name">
            <i />
          </p>
          <p className="ix-line">
            <i />
            <i />
          </p>
          {indexPictures ? <span className="it-pic" /> : null}
        </li>
      ))}
    </ol>
  );
}

export function LoadingOverview() {
  return (
    <div className="tp-overview bones" aria-hidden="true">
      <div className="tp-lines">
        {LINES.map((at) => (
          <p key={at} className="tp-line">
            <i />
            <i />
            <i />
          </p>
        ))}
      </div>
    </div>
  );
}

export function LoadingTopicItems() {
  return (
    <ol className="ti-list bones" aria-hidden="true">
      {PLACES.map((at) => (
        <li key={at} className="rl-row ti-row">
          <p className="ti-name">
            <i />
          </p>
          <p className="ti-from">
            <i />
          </p>
          <p className="ti-sum">
            <i />
            <i />
          </p>
          <Picture />
        </li>
      ))}
    </ol>
  );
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
