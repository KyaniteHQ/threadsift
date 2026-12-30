import { LOADING_LABEL } from "../base/text.ts";

const GHOST_ROWS = [0, 1, 2, 3, 4, 5, 6, 7] as const;

export const RESULTS_ID = "results";

function GhostRow() {
  return (
    <div className="it it-ghost">
      <h3 className="it-title">
        <i />
      </h3>
      <div className="it-meta">
        <p className="it-facts">
          <span className="it-from">
            <i />
          </span>
        </p>
      </div>
      <p className="it-sum">
        <i />
        <i />
      </p>
      <span className="it-pic" />
    </div>
  );
}

export function GhostRows() {
  return GHOST_ROWS.map((at) => (
    <li key={at}>
      <GhostRow />
    </li>
  ));
}

export function LoadingNote() {
  return <span className="vh">{LOADING_LABEL}</span>;
}

export function LoadingItems() {
  return (
    <>
      <LoadingNote />
      <div className="items" aria-hidden="true">
        <div className="it-group">
          <p className="it-day">
            <i />
          </p>
          <ol className="it-list">
            <GhostRows />
          </ol>
        </div>
      </div>
    </>
  );
}

export function Notice({
  text,
  action,
  label,
}: Readonly<{ text: string; action: () => void; label: string }>) {
  return (
    <div className="noresults">
      <p>{text}</p>
      <button type="button" className="btn" onClick={action}>
        {label}
      </button>
    </div>
  );
}
