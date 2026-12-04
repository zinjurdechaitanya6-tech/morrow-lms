import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { LearningEventType, Role } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ROLES_KEY } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { AnalyticsQueryDto } from './dto/analytics.dto';

void test('AnalyticsController is protected by JwtAuthGuard, RolesGuard, and Role.ADMIN', () => {
  const guards = Reflect.getMetadata(GUARDS_METADATA, AnalyticsController) as unknown[];
  const roles = Reflect.getMetadata(ROLES_KEY, AnalyticsController) as Role[];
  assert.ok(Array.isArray(guards));
  assert.ok(guards.includes(JwtAuthGuard));
  assert.ok(guards.includes(RolesGuard));
  assert.deepEqual(roles, [Role.ADMIN]);
});

void test('AnalyticsQueryDto validates optional ISO date strings', async () => {
  const valid = plainToInstance(AnalyticsQueryDto, {
    from: '2026-01-01',
    to: '2026-01-31',
  });
  assert.equal((await validate(valid)).length, 0);

  const invalid = plainToInstance(AnalyticsQueryDto, {
    from: 'not-a-date',
  });
  assert.equal((await validate(invalid)).length > 0, true);
});

void test('AnalyticsService.getOverview aggregates matching courseCtr population, placement CTR, and date filters without user-level data', async () => {
  const capturedQueries: Array<Record<string, unknown>> = [];

  const prisma = {
    learningEvent: {
      count: async (args: { where: { eventType: LearningEventType; createdAt: unknown } }) => {
        capturedQueries.push(args.where as unknown as Record<string, unknown>);
        return args.where.eventType === LearningEventType.VIEW ? 20 : 0;
      },
      findMany: async (args: Record<string, unknown>) => {
        capturedQueries.push(args);
        return [
          // Catalog/Explore course cards (included in courseCtr, excluded from recommendationCtr)
          { eventType: LearningEventType.RECO_IMPRESSION, metadata: { placement: 'catalog' } },
          { eventType: LearningEventType.RECO_IMPRESSION, metadata: { placement: 'explore' } },
          { eventType: LearningEventType.RECO_CLICK, metadata: { placement: 'explore' } },
          // Recommendation placements (included in both courseCtr and recommendationCtr)
          { eventType: LearningEventType.RECO_IMPRESSION, metadata: { placement: 'home-recommended' } },
          { eventType: LearningEventType.RECO_IMPRESSION, metadata: { placement: 'home-recommended' } },
          { eventType: LearningEventType.RECO_CLICK, metadata: { placement: 'home-recommended' } },
          { eventType: LearningEventType.RECO_IMPRESSION, metadata: { placement: 'course-similar' } },
        ];
      },
    },
    enrollment: {
      count: async () => 5,
    },
    lessonProgress: {
      count: async (args: { where: { completed?: boolean } }) =>
        args.where.completed ? 12 : 16,
    },
    quizAttempt: {
      count: async (args: { where: { passed?: boolean } }) =>
        args.where.passed ? 8 : 10,
    },
  };

  const service = new AnalyticsService(prisma as never);
  const result = await service.getOverview({ from: '2026-11-01', to: '2026-11-30' });

  assert.equal(result.range.from, '2026-11-01T00:00:00.000Z');
  assert.equal(result.range.to, '2026-11-30T23:59:59.999Z');

  // All tracked cards: 2 clicks / 5 impressions = 0.4
  assert.equal(result.metrics.courseCtr.numerator, 2);
  assert.equal(result.metrics.courseCtr.denominator, 5);
  assert.equal(result.metrics.courseCtr.rate, 0.4);

  assert.equal(result.metrics.enrollmentConversion.numerator, 5);
  assert.equal(result.metrics.enrollmentConversion.denominator, 20);
  assert.equal(result.metrics.enrollmentConversion.rate, 0.25);

  assert.equal(result.metrics.lessonCompletionRate.numerator, 12);
  assert.equal(result.metrics.lessonCompletionRate.denominator, 16);
  assert.equal(result.metrics.lessonCompletionRate.rate, 0.75);

  assert.equal(result.metrics.quizPassRate.numerator, 8);
  assert.equal(result.metrics.quizPassRate.denominator, 10);
  assert.equal(result.metrics.quizPassRate.rate, 0.8);

  // Recommendation placements only: 1 click / 3 impressions = 0.3333
  assert.equal(result.metrics.recommendationCtr.numerator, 1);
  assert.equal(result.metrics.recommendationCtr.denominator, 3);
  assert.equal(result.metrics.recommendationCtr.rate, 0.3333);

  assert.deepEqual(result.recommendationByPlacement, [
    { placement: 'course-similar', impressions: 1, clicks: 0, ctr: 0 },
    { placement: 'home-recommended', impressions: 2, clicks: 1, ctr: 0.5 },
  ]);

  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes('userId'), false);
  assert.equal(serialized.includes('email'), false);
  assert.ok(capturedQueries.length > 0);
});

void test('AnalyticsService.getOverview handles zero denominators and rejects inverted date ranges', async () => {
  const emptyPrisma = {
    learningEvent: {
      count: async () => 0,
      findMany: async () => [],
    },
    enrollment: { count: async () => 0 },
    lessonProgress: { count: async () => 0 },
    quizAttempt: { count: async () => 0 },
  };

  const service = new AnalyticsService(emptyPrisma as never);
  const zeroResult = await service.getOverview({});
  assert.equal(zeroResult.metrics.courseCtr.rate, 0);
  assert.equal(zeroResult.metrics.recommendationCtr.rate, 0);

  await assert.rejects(
    () => service.getOverview({ from: '2026-12-10', to: '2026-12-01' }),
    BadRequestException,
  );
});
