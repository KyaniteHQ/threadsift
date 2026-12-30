import { z } from "zod";

export const COMMENT_ID_MAX = 29;

export const CommentId = z
  .string()
  .max(COMMENT_ID_MAX)
  .regex(/^[A-Za-z\d]+$/u)
  .toLowerCase();
