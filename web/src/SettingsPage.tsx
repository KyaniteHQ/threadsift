import { Component, createRef } from "react";

import { SETTINGS } from "./access-text.ts";
import { PageFrame } from "./PageFrame.tsx";
import { RestoreFlowProvider } from "./restore-context.tsx";
import { SettingsRail } from "./SettingsRail.tsx";
import { SETTINGS_LINKS, SettingsSections } from "./SettingsSections.tsx";
import { useShell } from "./shell-context.ts";
import { useHashTarget } from "./use-hash-target.ts";
import { landing } from "./use-section-in-view.ts";
import { useSettingsLoad } from "./use-settings-load.ts";

type Sections = Readonly<ReturnType<typeof useSettingsLoad>>;

interface Anchor {
  readonly scroller: HTMLElement;
  readonly section: HTMLElement;
  readonly top: number;
}

class SettingsMain extends Component<Sections, Record<string, never>, Anchor | null> {
  private readonly main = createRef<HTMLElement>();

  override getSnapshotBeforeUpdate(previous: Sections): Anchor | null {
    const main = this.main.current;
    const scroller = main?.closest<HTMLElement>(".pg");
    if (!main || !scroller || scroller.scrollTop === 0 || previous.loaded === this.props.loaded) {
      return null;
    }

    const first = main.firstElementChild;
    if (first === null) return null;
    const start = scroller.getBoundingClientRect().top + landing(scroller, first);
    for (const section of main.querySelectorAll<HTMLElement>(":scope > .sec")) {
      const bounds = section.getBoundingClientRect();
      if (bounds.bottom > start + 1) return { scroller, section, top: bounds.top };
    }
    return null;
  }

  override componentDidUpdate(
    _previous: Sections,
    _state: Readonly<Record<string, never>>,
    anchor?: Anchor | null,
  ) {
    if (!anchor) return;
    const { scroller, section, top } = anchor;
    const shift = section.getBoundingClientRect().top - top;
    if (shift !== 0) scroller.scrollTop += shift;
  }

  override render() {
    return (
      <main ref={this.main} className="st-main" aria-busy={this.props.pending}>
        <SettingsSections loaded={this.props.loaded} />
      </main>
    );
  }
}

export function SettingsPage() {
  const { look } = useShell();
  const sections = useSettingsLoad(SETTINGS_LINKS);

  useHashTarget(look.ready);

  return (
    <RestoreFlowProvider>
      <PageFrame title={SETTINGS.title} column="settings">
        <div className="pg-col st-page">
          <SettingsRail />
          <SettingsMain {...sections} />
        </div>
      </PageFrame>
    </RestoreFlowProvider>
  );
}
