import { useDemoMode } from "./database-context.ts";

export function DemoNotice() {
  return useDemoMode() ? <p className="demo-notice">This is a read-only demo.</p> : null;
}
