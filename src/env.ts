import { z } from "zod";

const envSchema = z.object({
  TG_TOKEN: z.string().min(1, "TG_TOKEN is required"),
  TG_CHAT: z.string().min(1, "TG_CHAT is required"),
  LOAD_THRESHOLD: z.coerce.number().min(0).max(1).default(0.85),
  MEM_THRESHOLD: z.coerce.number().min(0).max(1).default(0.85),
  INTERVAL_MS: z.coerce.number().int().min(1_000).max(3_600_000).default(60_000),
});

export const env = envSchema.parse(process.env);
export type Env = typeof env;
