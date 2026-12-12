import { app } from './app.js';
import { env } from './config/env.js';

app.listen(env.PORT, '0.0.0.0', () => {
  // Do not print environment variables or credentials.
  console.info(`TailorBook AI Gateway listening on port ${env.PORT}`);
});