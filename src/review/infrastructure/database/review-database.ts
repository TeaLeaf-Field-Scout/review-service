import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

@Injectable()
export class ReviewDatabase implements OnApplicationShutdown {
  private readonly logger = new Logger(ReviewDatabase.name);
  private pool?: Pool;
  private database?: NodePgDatabase<typeof schema>;

  constructor(private readonly config: ConfigService) {}

  get client(): NodePgDatabase<typeof schema> {
    if (this.database) return this.database;

    const isTest = this.config.get<string>('NODE_ENV') === 'test';
    const prefix = isTest ? 'REVIEW_TEST_DB' : 'REVIEW_DB';
    const portKey = `${prefix}_PORT`;
    const passwordKey = `${prefix}_PASSWORD`;
    const rawPort =
      this.config.get<string>(portKey) || (isTest ? '55433' : '55432');
    const port = Number(rawPort);
    const password = this.config.get<string>(passwordKey);

    if (!/^\d+$/.test(rawPort) || port < 1 || port > 65535) {
      throw new Error(`${portKey} must be a TCP port between 1 and 65535.`);
    }
    if (!password?.trim()) {
      throw new Error(`${passwordKey} must be configured.`);
    }

    this.pool = new Pool({
      host: '127.0.0.1',
      port,
      database: isTest ? 'review_test' : 'review_dev',
      user: isTest ? 'review_test_app' : 'review_dev_app',
      password,
      ssl: false,
      max: 5,
      connectionTimeoutMillis: 3000,
      idleTimeoutMillis: 10000,
      statement_timeout: 5000,
    });
    this.pool.on('error', () => {
      this.logger.error('An idle Review database connection failed.');
    });
    this.database = drizzle(this.pool, { schema });
    return this.database;
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool?.end();
  }
}
