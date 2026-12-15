import { defineConfig } from 'drizzle-kit';

// Only used to generate SQL migrations from the schema; it never connects to a database.
export default defineConfig({
  dialect: 'postgresql',
  schema: './server/db/schema.ts',
  out: './server/db/migrations',
});
