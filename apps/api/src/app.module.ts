import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AnalyticsModule } from './analytics/analytics.module';
import { AuthModule } from './auth/auth.module';
import { CoursesModule } from './courses/courses.module';
import { EnrollmentsModule } from './enrollments/enrollments.module';
import { HealthController } from './health.controller';
import { InteractionsModule } from './interactions/interactions.module';
import { LessonsModule } from './lessons/lessons.module';
import { PrismaModule } from './prisma/prisma.module';
import { ProgressModule } from './progress/progress.module';
import { RatingsModule } from './ratings/ratings.module';
import { RecommendationsModule } from './recommendations/recommendations.module';
import { RedisModule } from './redis/redis.module';
import { SearchModule } from './search/search.module';
import { WorkersModule } from './workers/workers.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    PrismaModule,
    RedisModule,
    WorkersModule,
    AuthModule,
    CoursesModule,
    EnrollmentsModule,
    InteractionsModule,
    LessonsModule,
    ProgressModule,
    RatingsModule,
    SearchModule,
    RecommendationsModule,
    AnalyticsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
