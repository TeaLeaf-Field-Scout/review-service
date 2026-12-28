import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { sql } from 'drizzle-orm';
import { AppModule } from '../src/app.module';
import { ReviewDatabase } from '../src/review/infrastructure/database/review-database';

async function verify(): Promise<void> {
  const mode = process.argv[2];
  if (mode !== 'development' && mode !== 'test') {
    throw new Error('Pass development or test as the verification target.');
  }

  process.env.NODE_ENV = mode;
  const isTest = mode === 'test';
  const expectedDatabase = isTest ? 'review_test' : 'review_dev';
  const otherDatabase = isTest ? 'review_dev' : 'review_test';
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: false,
    abortOnError: false,
  });
  try {
    const result = await app.get(ReviewDatabase).client.execute<{
      database_name: string;
      role_name: string;
      server_major: number;
      peer_exists: boolean;
      can_create: boolean;
      can_create_in_public: boolean;
      can_create_temp: boolean;
      is_superuser: boolean;
    }>(sql`
      SELECT current_database() AS database_name,
             current_user AS role_name,
             current_setting('server_version_num')::integer / 10000 AS server_major,
             EXISTS (SELECT FROM pg_database WHERE datname = ${otherDatabase}) AS peer_exists,
             has_database_privilege(current_database(), 'CREATE') AS can_create,
             has_schema_privilege('public', 'CREATE') AS can_create_in_public,
             has_database_privilege(current_database(), 'TEMP') AS can_create_temp,
             (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS is_superuser
    `);
    const row = result.rows[0];
    if (
      row?.database_name !== expectedDatabase ||
      row.role_name !== `${expectedDatabase}_app` ||
      row.server_major !== 17 ||
      row.peer_exists ||
      row.can_create ||
      row.can_create_in_public ||
      row.can_create_temp ||
      row.is_superuser
    ) {
      throw new Error('Unexpected Review database identity or privileges.');
    }
    console.log(`Verified PostgreSQL 17 and Drizzle for Review ${mode}.`);
  } finally {
    await app.close();
  }
}

void verify().catch(() => {
  console.error(
    'Review database verification failed. Check the target, credentials, and Compose health.',
  );
  process.exitCode = 1;
});
