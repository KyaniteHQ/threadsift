import { stylePartsOf } from "./style-parts.ts";
import { LOADING_LABEL } from "./text.ts";
import type { Look } from "./use-root.ts";

const GHOST_ROWS = [0, 1, 2, 3, 4, 5, 6, 7] as const;

const GHOST_LINKS = [0, 1, 2] as const;

const GHOST_COVERS = [0, 1, 2, 3, 4] as const;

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

function GhostLead() {
  return (
    <div className="shelf-lead">
      <span className="it-pic" />
      <div className="shelf-text">
        <p className="shelf-title">
          <i />
          <i />
        </p>
        <p className="shelf-sum">
          <i />
        </p>
      </div>
    </div>
  );
}

function GhostTitle() {
  return (
    <span className="shelf-link">
      <span className="shelf-bones">
        <i />
        <i />
      </span>
    </span>
  );
}

function GhostOlder() {
  return (
    <div className="shelf-older">
      <p className="shelf-heading">
        <i />
      </p>
      <div className="shelf-older-item">
        <div className="shelf-older-row">
          <span className="it-pic" />
          <GhostTitle />
        </div>
      </div>
    </div>
  );
}

function GhostNew() {
  return (
    <div className="shelf-new">
      <p className="shelf-heading">
        <i />
      </p>
      <ul>
        {GHOST_LINKS.map((at) => (
          <li key={at}>
            <GhostTitle />
          </li>
        ))}
      </ul>
    </div>
  );
}

function GhostCovers() {
  return (
    <div className="tcs tcs-ghost" aria-hidden="true">
      <ul className="tc-list">
        {GHOST_COVERS.map((at) => (
          <li key={at}>
            <span className="tc" />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function GhostTop({ look }: Readonly<{ look: Look }>) {
  const { newFirst, topicCovers } = stylePartsOf(look);

  return (
    <>
      <div className="shelf shelf-ghost" aria-hidden="true" data-lead data-new data-older>
        {newFirst ? <GhostNew /> : null}
        <GhostLead />
        {newFirst ? null : <GhostNew />}
        <GhostOlder />
      </div>
      {topicCovers ? <GhostCovers /> : null}
    </>
  );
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
  disabled = false,
}: Readonly<{ text: string | null; action: () => void; label: string; disabled?: boolean }>) {
  return (
    <div className="noresults">
      {text === null ? null : <p>{text}</p>}
      <button type="button" className="btn" disabled={disabled} onClick={action}>
        {label}
      </button>
    </div>
  );
}
