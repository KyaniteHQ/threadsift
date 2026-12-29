import { PageFrame } from "../frame/PageFrame.tsx";
import { IMPORT } from "./import-text.ts";
import { FilePart, LinksPart, SkippedLines } from "./ImportParts.tsx";
import { RunAction, RunStatus } from "./ImportRun.tsx";
import { ProviderNotice } from "./ProviderNotice.tsx";
import { useImportInput } from "./use-import-input.ts";
import { useImportList } from "./use-import-list.ts";
import { shownRun, useImportRun } from "./use-import-run.ts";
import { useProviderNotice } from "./use-provider-notice.ts";

export function ImportPage() {
  const input = useImportInput();
  const { list, notices, check, retry } = useImportList(input.box);
  const runner = useImportRun(input.seal);
  const provider = useProviderNotice();
  const run = shownRun(runner.state, check);
  const locked = run.phase === "running";

  return (
    <PageFrame title={IMPORT.title}>
      <main className="pg-col">
        <LinksPart input={input} locked={locked} />
        <div className="acts">
          <RunAction
            check={check}
            links={list.links}
            reading={input.reading}
            composing={input.box.composing !== null}
            run={run}
            runner={runner}
            retry={retry}
          />
          <FilePart input={input} locked={locked} />
        </div>
        <RunStatus check={check} run={run} list={list} />
        <ProviderNotice notice={provider} />
        <SkippedLines notices={notices} />
      </main>
    </PageFrame>
  );
}
