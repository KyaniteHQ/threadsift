import { useDemoMode } from "./database-context.ts";
import { DEMO_TEXT } from "./text.ts";

export function DemoNotice() {
  const demo = useDemoMode();
  return demo ? (
    <section aria-label={DEMO_TEXT.notice} className="demo-notice">
      {DEMO_TEXT.notice}
    </section>
  ) : null;
}
