import { z } from "zod";

export const JsonSchema = z.json();

export type JsonValue = z.infer<typeof JsonSchema>;
