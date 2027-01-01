import { z } from "zod";

export const DIAGRAM_MAX_LENGTH = 20_000;

const LONGEST_SIDE = 8000;

const ColorSchema = z.string().regex(/^#[\da-f]{6}$/u);

const DiagramColorsSchema = z.strictObject({
  background: ColorSchema,
  surface: ColorSchema,
  text: ColorSchema,
  line: ColorSchema,
  hues: z.tuple([ColorSchema, ColorSchema, ColorSchema, ColorSchema]),
  dark: z.boolean(),
});

export type DiagramColors = z.infer<typeof DiagramColorsSchema>;

const TurnSchema = z.int().positive();

export const DrawRequestSchema = z.strictObject({
  turn: TurnSchema,
  text: z.string().max(DIAGRAM_MAX_LENGTH),
  colors: DiagramColorsSchema,
});

export type DrawRequest = z.infer<typeof DrawRequestSchema>;

const SideSchema = z.number().min(1).max(LONGEST_SIDE);

export const DrawAnswerSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("drawn"),
    turn: TurnSchema,
    width: SideSchema,
    height: SideSchema,
  }),
  z.strictObject({ kind: z.literal("failed"), turn: TurnSchema }),
]);

export type DrawAnswer = z.infer<typeof DrawAnswerSchema>;
