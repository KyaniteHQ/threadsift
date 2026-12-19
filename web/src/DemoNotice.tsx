import { useVisitor } from "./database-context.ts";
import { DEMO_TEXT } from "./text.ts";

export function DemoNotice() {
  const visitor = useVisitor();
  return visitor ? (
    <section aria-label={DEMO_TEXT.notice} className="demo-notice">
      {DEMO_TEXT.notice}
    </section>
  ) : null;
}
