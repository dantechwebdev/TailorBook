import type { NextFunction, Request, Response } from 'express';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { env } from '../config/env.js';

const jwks = createRemoteJWKSet(new URL(env.AUTH_JWKS_URL));

declare global {
  namespace Express {
    interface Request { auth?: { subject: string; claims: Record<string, unknown> } }
  }
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.header('authorization');
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'A valid sign-in session is required.' } });

  try {
    const verified = await jwtVerify(token, jwks, {
      issuer: env.AUTH_ISSUER,
      audience: env.AUTH_AUDIENCE
    });
    req.auth = { subject: verified.payload.sub ?? '', claims: verified.payload as Record<string, unknown> };
    if (!req.auth.subject) return res.status(401).json({ error: { code: 'INVALID_TOKEN', message: 'The access token has no subject.' } });
    return next();
  } catch {
    return res.status(401).json({ error: { code: 'INVALID_TOKEN', message: 'The sign-in session is invalid or expired.' } });
  }
}