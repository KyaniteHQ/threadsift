import type { ServiceTrouble } from "../../../src/core/contract/waiting-contract.ts";
import { settingPath } from "../base/address.ts";
import { AI_SETTINGS_LINK, LIBRARY_FAILED, NO_PROVIDER } from "../base/text.ts";
import { useVisitor } from "../data/database-context.ts";
import { ContentColumn } from "../frame/ContentColumn.tsx";
import { NOTICE_CLASS, NOTICE_LINE_CLASS } from "../frame/layout-class.ts";
import { TroubleLine } from "../frame/TroubleLine.tsx";
import { TEXT_BUTTON_CLASS } from "../kit/button-class.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { SaveNotice } from "../paste/SaveNotice.tsx";
import { useLibraryStore } from "../store/library-store.ts";
import { serviceLineOf } from "./service-text.ts";
import { Tidied } from "./Tidied.tsx";
import type { LibraryLinks } from "./use-library-paste.ts";
import type { LibraryView } from "./use-library-view.ts";
import { WaitingLinks } from "./WaitingLinks.tsx";

function Line({ text, to, label }: Readonly<{ text: string; to: string; label: string }>) {
  return (
    <div className={NOTICE_LINE_CLASS}>
      <p className="text-body">{text}</p>
      <InternalLink className={TEXT_BUTTON_CLASS} to={to}>
        {label}
      </InternalLink>
    </div>
  );
}

function ServiceLine({ trouble }: Readonly<{ trouble: ServiceTrouble }>) {
  return <Line {...serviceLineOf(trouble)} />;
}

function Trouble({ view: { library, actions } }: Readonly<{ view: LibraryView }>) {
  const { list } = library;
  const { items } = useLibraryStore();
  const isReady = list.status === "ready";

  if (isReady ? list.more !== "reload-failed" : list.status !== "failed") return null;

  return (
    <TroubleLine text={LIBRARY_FAILED} retry={isReady ? items.reload : actions.retryAndKeepPlace} />
  );
}

function isAsked({ paste: { shown }, waiting }: LibraryLinks): boolean {
  if (shown === null) return false;

  const sent = shown.kind === "many" ? shown.links : [shown.target.url];

  return waiting.links.some(({ url }) => sent.includes(url));
}

export function Notices({
  view,
  links,
  searching,
}: Readonly<{ view: LibraryView; links: LibraryLinks; searching: boolean }>) {
  const { counts, library } = view;
  const setsUp = !useVisitor() && counts?.providerSaved === false;
  const quiet = searching || library.list.status === "failed";
  const asked = !quiet && isAsked(links);

  return (
    <ContentColumn className={NOTICE_CLASS}>
      <Trouble view={view} />
      {asked && links.paste.shown?.kind === "notice" ? null : <SaveNotice paste={links.paste} />}
      {quiet ? null : (
        <>
          <WaitingLinks links={links} asked={asked} />
          {links.waiting.services.map((trouble) => (
            <ServiceLine key={trouble.service} trouble={trouble} />
          ))}
          {setsUp ? (
            <Line text={NO_PROVIDER} to={settingPath("ai")} label={AI_SETTINGS_LINK} />
          ) : null}
        </>
      )}
      <Tidied hidden={quiet} />
    </ContentColumn>
  );
}
