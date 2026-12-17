import { z } from "zod";
import { target } from "./duration";

export const source = z.object({
  idea: z.string().max(1000).default(""),
  script: z.string().max(5000).default(""),
  frames: z
    .array(
      z.object({
        at: z.number().finite().nonnegative().max(600),
        image: z.string().url().max(1024),
      }),
    )
    .max(8)
    .default([]),
});
const line = z.string().trim().min(1).max(400);
export const analysis = z.object({
  product: line,
  productName: z.string().trim().min(1).max(60),
  audience: line,
  motivation: line,
  reference: z
    .array(z.object({ at: z.number().min(0).max(600), observation: line }))
    .max(8),
  concepts: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(80),
        hook: line,
        story: line,
      }),
    )
    .length(3),
});
export const draft = z.object({
  idea: source.shape.idea,
  direction: z.string().max(1200),
  script: source.shape.script,
  seconds: target,
  features: z.string().max(500),
  title: z.string().trim().min(1).max(60),
});
export const creativeRequest = draft.extend({
  action: z.enum(["analyze", "write", "board", "shot"]),
  revision: z.number().int().nonnegative(),
  instruction: z.string().trim().max(600).default(""),
  shotId: z.string().uuid().optional(),
});
export type Draft = z.infer<typeof draft>;
export type CreativeRequest = z.infer<typeof creativeRequest>;
export interface Creative extends z.infer<typeof source> {
  analysis?: z.infer<typeof analysis>;
  direction?: string;
}
