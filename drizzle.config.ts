import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/review/infrastructure/database/schema/index.ts',
  out: './drizzle/review',
});
