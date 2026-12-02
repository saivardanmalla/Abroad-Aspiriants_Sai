import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  CORS_ORIGIN: z.string().default('http://localhost:8080'),
  DATABASE_URL: z
    .string()
    .default('postgresql://postgres:postgres@localhost:5432/abroad_aspirants'),
});

export const env = EnvSchema.parse(process.env);
