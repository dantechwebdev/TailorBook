import 'express-serve-static-core';

declare module 'express-serve-static-core' {
  interface Request {
    id: string;
    log?: { error: (obj: unknown, message: string) => void };
  }
}