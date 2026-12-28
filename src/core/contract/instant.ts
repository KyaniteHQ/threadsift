import { z } from "zod";

export const InstantSchema = z.iso
  .datetime({ offset: true })
  .transform((value) => Date.parse(value));
