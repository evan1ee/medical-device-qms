import pg from 'pg';
import { z } from 'zod';
import { createApp } from './app.ts';
import { Services } from './services.ts';

const env = z.object({ DATABASE_URL: z.url(), HOST: z.string().default('127.0.0.1'), PORT: z.coerce.number().int().default(3001) }).parse(process.env);
const app = await createApp(new Services(new pg.Pool({ connectionString: env.DATABASE_URL })));
await app.listen(env.PORT, env.HOST);
