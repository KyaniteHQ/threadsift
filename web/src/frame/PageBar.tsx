import { useCallback, useMemo, useState } from "react";

import { libraryPath } from "../base/address.ts";
import { isSearching } from "../base/filters.ts";
import { useNavigate } from "../base/navigate-context.ts";
import { SaveNotice } from "../paste/SaveNotice.tsx";
import { usePagePaste } from "../paste/use-page-paste.ts";
import { ContentColumn } from "./ContentColumn.tsx";
import { NOTICE_CLASS, PAGE_CLASS } from "./layout-class.ts";
import { TopBar } from "./TopBar.tsx";

function usePageSearch() {
  const navigate = useNavigate();
  const [text, change] = useState("");

  const submit = useCallback(() => {
    if (isSearching({ q: text })) navigate(libraryPath({ q: text }));
  }, [navigate, text]);

  return useMemo(() => ({ text, change, submit }), [submit, text]);
}

export function PageBar() {
  const paste = usePagePaste();

  return (
    <>
      <TopBar paste={paste} search={usePageSearch()} />
      <div className={PAGE_CLASS}>
        <ContentColumn className={NOTICE_CLASS}>
          <SaveNotice paste={paste} />
        </ContentColumn>
      </div>
    </>
  );
}
