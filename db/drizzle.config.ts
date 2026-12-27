import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: ['packages/kernel/src/infrastructure/schema.ts', 'packages/contexts/*/src/infrastructure/schema.ts'],
  out: 'db/migrations',
  schemaFilter: ['kernel', 'access', 'product', 'design', 'risk', 'verification', 'documents', 'change', 'ai_work', 'regulatory'],
});
