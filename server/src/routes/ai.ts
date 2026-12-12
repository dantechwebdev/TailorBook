import { Router } from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';
import { requireAuth } from '../security/auth.js';
import { runRelay } from '../ai/relay.js';

const router = Router();
router.use(requireAuth);
router.use(rateLimit({
  windowMs: env.AI_RATE_LIMIT_WINDOW_MS,
  limit: env.AI_RATE_LIMIT_MAX,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => req.auth?.subject ?? 'missing-auth-subject'
}));
const imageSchema = z.object({
  base64: z.string().min(1).max(7_000_000),
  mimeType: z.string().regex(/^image\/(jpeg|png|webp)$/),
  role: z.enum(['outfit', 'fabric'])
});
const requestSchema = z.object({
  task: z.enum(['chat', 'design']),
  prompt: z.string().trim().min(1).max(20_000),
  context: z.record(z.unknown()).optional(),
  referenceImages: z.array(imageSchema).max(4).optional()
});

router.post('/relay', async (req, res, next) => {
  const parsed = requestSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'INVALID_REQUEST', message: 'The AI request is invalid.', details: parsed.error.flatten() } });

  try {
    const result = await runRelay(parsed.data);
    return res.json({ requestId: req.id, ...result });
  } catch (error) {
    return next(error);
  }
});

export default router;