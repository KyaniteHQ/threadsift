import { DEMO_TEXT } from "../base/text.ts";
import { useVisitor } from "../data/database-context.ts";

export function DemoNotice() {
  const visitor = useVisitor();
  return visitor ? (
    <section aria-label={DEMO_TEXT.notice} className="demo-notice">
      {DEMO_TEXT.notice}
    </section>
  ) : null;
}
