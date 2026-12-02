import pino from 'pino';
import { createApp } from './app.js';
import { env } from './config/env.js';

const logger = pino({ level: env.NODE_ENV === 'production' ? 'info' : 'debug' });
const app = createApp();

app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'Backend server listening');
});
