import { IMPORT } from "./import-text.ts";
import { FilePart, PastePart } from "./ImportParts.tsx";
import { RunAction, RunStatus } from "./ImportRun.tsx";
import { PageFrame } from "./PageFrame.tsx";
import { ProviderNotice } from "./ProviderNotice.tsx";
import { RedditNote } from "./RedditNote.tsx";
import { useImportInput } from "./use-import-input.ts";
import { useImportList } from "./use-import-list.ts";
import { shownRun, useImportRun } from "./use-import-run.ts";

export function ImportPage() {
  const input = useImportInput();
  const { list, check, retry } = useImportList(input.text);
  const runner = useImportRun(input.seal);
  const run = shownRun(runner.state, check);
  const locked = run.phase === "running";
  const finished = run.phase === "ended" && run.outcome.ending.kind === "finished";

  return (
    <PageFrame title={IMPORT.title}>
      <main className="pg-col imp-col">
        <div className="imp-form">
          <PastePart input={input} list={list} locked={locked} ran={run.phase !== "idle"}>
            <RunAction
              check={check}
              links={list.links}
              reading={input.reading}
              run={run}
              runner={runner}
              retry={retry}
            />
          </PastePart>
          <FilePart input={input} locked={locked} />
        </div>
        <RunStatus check={check} run={run} total={list.links.length} />
        <RedditNote links={list.links} finished={finished} />
        <ProviderNotice />
      </main>
    </PageFrame>
  );
}
