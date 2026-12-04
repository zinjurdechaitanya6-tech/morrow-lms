import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { NotFoundException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { LearningEventType, Role } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PrismaService } from '../prisma/prisma.service';
import { SyncQueueService } from '../workers/sync-queue.service';
import { RecordInteractionDto } from './dto/interactions.dto';
import { InteractionsController } from './interactions.controller';
import { InteractionsService } from './interactions.service';

void test('RecordInteractionDto accepts VIEW, RECO_IMPRESSION, RECO_CLICK and rejects forged domain event types', async () => {
  for (const allowed of ['VIEW', 'RECO_IMPRESSION', 'RECO_CLICK'] as const) {
    const valid = plainToInstance(RecordInteractionDto, {
      courseId: 'c1',
      eventType: allowed,
      placement: 'home-recommended',
      source: 'course-detail',
    });
    assert.equal((await validate(valid)).length, 0);
  }

  for (const forged of ['ENROLL', 'COMPLETE', 'QUIZ_PASS', 'RATE', 'WISHLIST']) {
    const invalid = plainToInstance(RecordInteractionDto, {
      courseId: 'c1',
      eventType: forged,
    });
    const errors = await validate(invalid);
    assert.equal(errors.length > 0, true, `Expected ${forged} to be rejected`);
  }

  const missingCourse = plainToInstance(RecordInteractionDto, {
    courseId: '',
    eventType: 'VIEW',
  });
  assert.equal((await validate(missingCourse)).length > 0, true);
});

void test('InteractionsController is protected by JwtAuthGuard', () => {
  const guards = Reflect.getMetadata(GUARDS_METADATA, InteractionsController) as unknown[];
  assert.ok(Array.isArray(guards) && guards.includes(JwtAuthGuard));
});

void test('InteractionsService.recordView persists VIEW event and enqueues reco-sync without blocking', async () => {
  let createdData: Record<string, unknown> | undefined;
  let queuedPayload: Record<string, unknown> | undefined;

  const prisma = {
    course: {
      findUnique: async () => ({
        id: 'c1',
        isPublished: true,
        archivedAt: null,
        instructorId: 'inst-mina',
      }),
    },
    learningEvent: {
      create: async (args: { data: Record<string, unknown> }) => {
        createdData = args.data;
        return {
          id: 'ev-1',
          courseId: 'c1',
          eventType: LearningEventType.VIEW,
          createdAt: new Date(),
        };
      },
    },
  } as unknown as PrismaService;

  const syncQueue = {
    enqueueRecoEvent: async (payload: Record<string, unknown>) => {
      queuedPayload = payload;
      throw new Error('Simulated Redis queue failure');
    },
  } as unknown as SyncQueueService;

  const service = new InteractionsService(prisma, syncQueue);
  const result = await service.recordView(
    { id: 'demo', email: 'demo@morrow.local', role: Role.STUDENT },
    { courseId: 'c1', eventType: 'VIEW', source: 'course-detail' },
  );

  assert.equal(result.accepted, true);
  assert.equal(createdData?.userId, 'demo');
  assert.equal(createdData?.courseId, 'c1');
  assert.equal(createdData?.eventType, LearningEventType.VIEW);
  assert.deepEqual(createdData?.metadata, { source: 'course-detail' });
  assert.deepEqual(queuedPayload, {
    userId: 'demo',
    courseId: 'c1',
    eventType: LearningEventType.VIEW,
  });
});

void test('InteractionsService.recordView throws NotFoundException for unpublished/archived course when not enrolled', async () => {
  const prisma = {
    course: {
      findUnique: async () => ({
        id: 'c9',
        isPublished: false,
        archivedAt: new Date(),
        instructorId: 'inst-mina',
      }),
    },
    enrollment: {
      findUnique: async () => null,
    },
  } as unknown as PrismaService;

  const syncQueue = { enqueueRecoEvent: async () => undefined } as unknown as SyncQueueService;
  const service = new InteractionsService(prisma, syncQueue);

  await assert.rejects(
    () =>
      service.recordView(
        { id: 'demo', email: 'demo@morrow.local', role: Role.STUDENT },
        { courseId: 'c9', eventType: 'VIEW' },
      ),
    NotFoundException,
  );
});
