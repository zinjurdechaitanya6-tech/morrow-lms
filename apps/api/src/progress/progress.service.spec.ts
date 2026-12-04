import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { EnrollmentStatus, LearningEventType, LessonType, Role } from '@prisma/client';
import { LessonsService } from '../lessons/lessons.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { SyncQueueService } from '../workers/sync-queue.service';
import { ProgressService } from './progress.service';

function createBaseMocks(options: {
  lessonType: LessonType;
  durationSeconds: number;
  existingWatched: number;
  existingCompleted: boolean;
  hasQuiz: boolean;
  quizPassed: boolean;
}) {
  const createdEvents: Array<{ eventType: LearningEventType }> = [];
  let createdCertificate: { id: string; serialNumber: string } | null = null;
  let enrollmentStatus: EnrollmentStatus = EnrollmentStatus.ACTIVE;

  const tx = {
    lessonProgress: {
      findUnique: async () =>
        options.existingWatched > 0 || options.existingCompleted
          ? {
              watchedSeconds: options.existingWatched,
              completed: options.existingCompleted,
              completedAt: options.existingCompleted ? new Date() : null,
            }
          : null,
      upsert: async (args: {
        create: { watchedSeconds: number; completed: boolean };
        update: { completed?: boolean };
      }) => {
        const completed = options.existingCompleted || Boolean(args.update.completed ?? args.create.completed);
        return {
          watchedSeconds: options.existingWatched + args.create.watchedSeconds,
          completed,
        };
      },
      findMany: async ({ where }: { where: { completed: boolean } }) =>
        where.completed && (options.existingCompleted || createdEvents.some((e) => e.eventType === LearningEventType.COMPLETE))
          ? [{ lessonId: 'l1' }]
          : [],
    },
    learningEvent: {
      create: async (args: { data: { eventType: LearningEventType } }) => {
        createdEvents.push({ eventType: args.data.eventType });
        return { id: `ev-${createdEvents.length}` };
      },
    },
    lesson: {
      findMany: async () => [
        { id: 'l1', quiz: options.hasQuiz ? { id: 'q1' } : null },
      ],
    },
    quizAttempt: {
      findMany: async () => (options.quizPassed ? [{ quizId: 'q1' }] : []),
      create: async (args: { data: { score: number; passed: boolean } }) => ({
        id: 'att-1',
        score: args.data.score,
        passed: args.data.passed,
        responses: [],
      }),
    },
    enrollment: {
      update: async (args: { data: { status: EnrollmentStatus } }) => {
        enrollmentStatus = args.data.status;
        return { id: 'enr-1', status: enrollmentStatus };
      },
    },
    courseSkill: {
      findMany: async () => [{ skillId: 'sk-1' }],
    },
    userSkill: {
      upsert: async () => ({}),
    },
    certificate: {
      findUnique: async () => createdCertificate,
      create: async (args: { data: { serialNumber: string } }) => {
        createdCertificate = { id: 'cert-1', serialNumber: args.data.serialNumber };
        return createdCertificate;
      },
    },
  };

  const prisma = {
    enrollment: {
      findUnique: async () => ({ id: 'enr-1', courseId: 'c1', status: enrollmentStatus }),
    },
    lesson: {
      findUnique: async () => ({
        id: 'l1',
        type: options.lessonType,
        durationSeconds: options.durationSeconds,
        module: { courseId: 'c1' },
        quiz: options.hasQuiz
          ? {
              id: 'q1',
              passScore: 70,
              questions: [
                {
                  id: 'qq1',
                  options: [{ id: 'opt1' }, { id: 'opt2' }],
                  answerKey: { correctOptionId: 'opt2' },
                  skill: null,
                },
              ],
            }
          : null,
      }),
    },
    $transaction: async <T>(fn: (t: typeof tx) => Promise<T>) => fn(tx),
  } as unknown as PrismaService;

  const redis = { delCacheKeys: async () => undefined } as unknown as RedisService;
  const syncQueue = { enqueueRecoEvent: async () => undefined } as unknown as SyncQueueService;

  return { prisma, redis, syncQueue, createdEvents, getCert: () => createdCertificate };
}

void test('VIDEO COMPLETE below 90% threshold is rejected server-side', async () => {
  const { prisma, redis, syncQueue } = createBaseMocks({
    lessonType: LessonType.VIDEO,
    durationSeconds: 100,
    existingWatched: 80,
    existingCompleted: false,
    hasQuiz: false,
    quizPassed: false,
  });

  const service = new ProgressService(prisma, redis, syncQueue);
  await assert.rejects(
    () =>
      service.recordProgressEvent('u1', {
        courseId: 'c1',
        lessonId: 'l1',
        eventType: 'COMPLETE',
        watchedSeconds: 5, // 85 < 90
      }),
    BadRequestException,
  );
});

void test('VIDEO WATCH reaching 90% auto-completes once without duplicate COMPLETE events', async () => {
  const { prisma, redis, syncQueue, createdEvents, getCert } = createBaseMocks({
    lessonType: LessonType.VIDEO,
    durationSeconds: 100,
    existingWatched: 80,
    existingCompleted: false,
    hasQuiz: false,
    quizPassed: false,
  });

  const service = new ProgressService(prisma, redis, syncQueue);
  const res = await service.recordProgressEvent('u1', {
    courseId: 'c1',
    lessonId: 'l1',
    eventType: 'WATCH',
    watchedSeconds: 10, // 80 + 10 = 90 >= 90
  });

  assert.equal(res.lessonProgress?.completed, true);
  assert.equal(res.courseCompleted, true);
  assert.ok(getCert());
  assert.deepEqual(createdEvents, [{ eventType: LearningEventType.COMPLETE }]);

  // Subsequent WATCH on already-completed lesson logs WATCH, not a second COMPLETE
  const { prisma: prisma2, createdEvents: events2 } = createBaseMocks({
    lessonType: LessonType.VIDEO,
    durationSeconds: 100,
    existingWatched: 90,
    existingCompleted: true,
    hasQuiz: false,
    quizPassed: false,
  });
  const service2 = new ProgressService(prisma2, redis, syncQueue);
  await service2.recordProgressEvent('u1', {
    courseId: 'c1',
    lessonId: 'l1',
    eventType: 'WATCH',
    watchedSeconds: 5,
  });
  assert.deepEqual(events2, [{ eventType: LearningEventType.WATCH }]);
});

void test('Lesson with quiz requires passing quiz before course completion and certificate', async () => {
  const { prisma, redis, syncQueue, getCert } = createBaseMocks({
    lessonType: LessonType.TEXT,
    durationSeconds: 300,
    existingWatched: 0,
    existingCompleted: false,
    hasQuiz: true,
    quizPassed: false,
  });

  const progressService = new ProgressService(prisma, redis, syncQueue);
  const textCompleteRes = await progressService.recordProgressEvent('u1', {
    courseId: 'c1',
    lessonId: 'l1',
    eventType: 'COMPLETE',
  });
  assert.equal(textCompleteRes.lessonProgress?.completed, true);
  assert.equal(textCompleteRes.courseCompleted, false);
  assert.equal(getCert(), null);

  // Failing quiz attempt does not complete course
  const lessonsService = new LessonsService(prisma, redis, syncQueue);
  const failQuiz = await lessonsService.submitQuiz(
    'l1',
    { answers: [{ questionId: 'qq1', optionId: 'opt1' }] },
    { id: 'u1', email: 'u1@morrow.local', role: Role.STUDENT },
  );
  assert.equal(failQuiz.passed, false);
  assert.equal(failQuiz.courseCompleted, false);
  assert.equal(failQuiz.certificate, null);

  // Passing quiz attempt after lesson completion finalizes course & certificate
  const { prisma: prismaPass, getCert: getPassCert } = createBaseMocks({
    lessonType: LessonType.TEXT,
    durationSeconds: 300,
    existingWatched: 0,
    existingCompleted: true,
    hasQuiz: true,
    quizPassed: true,
  });
  const lessonsServicePass = new LessonsService(prismaPass, redis, syncQueue);
  const passQuiz = await lessonsServicePass.submitQuiz(
    'l1',
    { answers: [{ questionId: 'qq1', optionId: 'opt2' }] },
    { id: 'u1', email: 'u1@morrow.local', role: Role.STUDENT },
  );
  assert.equal(passQuiz.passed, true);
  assert.equal(passQuiz.courseCompleted, true);
  assert.ok(getPassCert());
});

void test('getCourseProgress returns issued certificate when course is completed', async () => {
  const { redis, syncQueue } = createBaseMocks({
    lessonType: LessonType.TEXT,
    durationSeconds: 300,
    existingWatched: 0,
    existingCompleted: true,
    hasQuiz: true,
    quizPassed: true,
  });

  const mockCert = {
    id: 'cert-1',
    userId: 'u1',
    courseId: 'c1',
    serialNumber: 'MORROW-CERT-1',
    issuedAt: new Date('2026-12-04T00:00:00.000Z'),
  };

  const prisma = {
    enrollment: {
      findUnique: async () => ({
        id: 'enr-1',
        status: 'COMPLETED',
        course: {
          modules: [
            {
              lessons: [
                {
                  id: 'l1',
                  title: 'Lesson 1',
                  type: LessonType.TEXT,
                  durationSeconds: 300,
                  quiz: { id: 'q1' },
                },
              ],
            },
          ],
        },
        lessonProgress: [
          {
            lessonId: 'l1',
            watchedSeconds: 0,
            completed: true,
            completedAt: new Date('2026-12-04T00:00:00.000Z'),
          },
        ],
      }),
    },
    quizAttempt: {
      findMany: async () => [{ quizId: 'q1' }],
    },
    certificate: {
      findUnique: async () => mockCert,
    },
  };

  const progressService = new ProgressService(prisma as never, redis, syncQueue);
  const res = await progressService.getCourseProgress('u1', 'c1');

  assert.equal(res.status, 'COMPLETED');
  assert.equal(res.progressPercent, 100);
  assert.deepEqual(res.certificate, mockCert);
  assert.equal(res.lessons[0].quizPassed, true);
});
