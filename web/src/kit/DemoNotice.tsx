import { DEMO_TEXT } from "../base/text.ts";
import { useVisitor } from "../data/database-context.ts";

export function DemoNotice() {
  const visitor = useVisitor();
  return visitor ? (
    <section aria-label={DEMO_TEXT.notice} className="bg-tint px-5 py-2 text-center text-meta">
      {DEMO_TEXT.notice}
    </section>
  ) : null;
}
