import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8080),
  CORS_ORIGINS: z.string().default(''),
  AUTH_JWKS_URL: z.string().url(),
  AUTH_ISSUER: z.string().url(),
  AUTH_AUDIENCE: z.string().min(1),
  AI_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  AI_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  AI_MAX_REQUEST_BYTES: z.coerce.number().int().positive().default(33_554_432),
  AI_STAGE_VISION_PROVIDER: z.string().optional(),
  AI_STAGE_VISION_MODEL: z.string().optional(),
  AI_STAGE_REASONING_PROVIDER: z.string().optional(),
  AI_STAGE_REASONING_MODEL: z.string().optional(),
  AI_STAGE_DESIGN_PROVIDER: z.string().optional(),
  AI_STAGE_DESIGN_MODEL: z.string().optional(),
  AI_STAGE_REVIEW_PROVIDER: z.string().optional(),
  AI_STAGE_REVIEW_MODEL: z.string().optional()
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(`Invalid server environment: ${parsed.error.message}`);
}

export const env = parsed.data;
export const corsOrigins = env.CORS_ORIGINS.split(',').map((value) => value.trim()).filter(Boolean);