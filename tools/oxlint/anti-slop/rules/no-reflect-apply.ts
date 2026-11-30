import { reflectMethodRule } from "../shared/reflect-method.ts";

export const noReflectApplyRule = reflectMethodRule({
  method: "apply",
  messageId: "reflectApply",
  description:
    "Disallow Reflect.apply; call typed functions directly or model dynamic dispatch behind an interface.",
  message:
    "Replace `Reflect.apply` with a typed function call. Model dynamic dispatch behind a named interface.",
});
