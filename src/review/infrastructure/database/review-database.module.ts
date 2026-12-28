import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { parse } from 'dotenv';
import { ReviewDatabase } from './review-database';

@Module({
  imports: [
    ConfigModule.forRoot({ envFilePath: '.env.review', parser: parse }),
  ],
  providers: [ReviewDatabase],
  exports: [ReviewDatabase],
})
export class ReviewDatabaseModule {}
