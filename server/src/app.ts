import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import pinoHttp from 'pino-http';
import { randomUUID } from 'node:crypto';
import { env, corsOrigins } from './config/env.js';
import aiRoutes from './routes/ai.js';

export const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  req.id = randomUUID();
  res.setHeader('X-Request-Id', req.id);
  next();
});
app.use(helmet());
app.use(cors({ origin: corsOrigins.length ? corsOrigins : false, credentials: false }));
app.use(express.json({ limit: env.AI_MAX_REQUEST_BYTES }));
app.use(pinoHttp({ redact: ['req.headers.authorization', 'req.body.referenceImages'] }));

app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'tailorbook-ai-gateway' }));
app.use('/v1/ai', rateLimit({
  windowMs: env.AI_RATE_LIMIT_WINDOW_MS,
  limit: env.AI_RATE_LIMIT_MAX,
  standardHeaders: 'draft-7',
  legacyHeaders: false
}), aiRoutes);

app.use((error: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const err = error as Error & { status?: number; code?: string };
  const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
  console.error('AI gateway request failed', { requestId: req.id, status, code: err.code });
  res.status(status).json({
    error: {
      code: err.code ?? 'INTERNAL_ERROR',
      message: status === 500 ? 'The request could not be completed.' : err.message,
      requestId: req.id
    }
  });
});