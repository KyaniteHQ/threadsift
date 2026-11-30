import { reflectMethodRule } from "../shared/reflect-method.ts";

export const noReflectGetRule = reflectMethodRule({
  method: "get",
  messageId: "reflectGet",
  description:
    "Disallow Reflect.get; use typed property access or parse dynamic input into a domain type.",
  message:
    "Replace `Reflect.get` with typed property access. Parse dynamic input into a named domain type before reading it.",
});
