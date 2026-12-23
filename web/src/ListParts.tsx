import type { ReactNode } from "react";

import { LOADING_LABEL } from "./text.ts";

const SKELETON_ROWS = [0, 1, 2] as const;
function Ghost({ row, line, title }: Readonly<{ row: string; line: string; title: string }>) {
  return (
    <div className={`${row} it-ghost`} aria-hidden="true">
      <div className={line}>
        <i />
      </div>
      <div className="it-heading">
        <p className={title}>
          <i />
        </p>
      </div>
    </div>
  );
}

export function Skeleton({
  label,
  row,
  title,
}: Readonly<{ label: string; row: string; title: string }>) {
  return (
    <>
      <span className="vh">{label}</span>
      {SKELETON_ROWS.map((at) => (
        <Ghost key={at} row={row} line="it-meta" title={title} />
      ))}
    </>
  );
}

export function GhostItems() {
  return SKELETON_ROWS.map((at) => (
    <li key={at} aria-hidden="true">
      <Ghost row="it" line="it-strip" title="it-title" />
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
      <ol className="items" aria-hidden="true">
        <GhostItems />
      </ol>
    </>
  );
}

export const RESULTS_ID = "results";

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

export function ListHead({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
  return (
    <section className="list-head">
      <p id={RESULTS_ID} className="results">
        {label}
      </p>
      {children}
    </section>
  );
}
