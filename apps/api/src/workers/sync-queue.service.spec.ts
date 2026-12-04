import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { JOB_RETENTION_POLICY, SyncQueueService } from './sync-queue.service';

function createWorkerHarness(options: {
  configValues?: Record<string, string | undefined>;
  deletedCount?: number;
} = {}) {
  const scheduledCalls: Array<{
    id: string;
    repeat: { pattern: string };
    template: { name: string; data: unknown; opts: unknown };
  }> = [];
  const purgeWhereCalls: Array<Record<string, unknown>> = [];
  const loggedMessages: string[] = [];

  const service = Object.create(SyncQueueService.prototype) as SyncQueueService;
  const mutable = service as unknown as {
    logger: { log: (m: string) => void; warn: (m: string) => void; error: (m: string) => void };
    config: { get: (k: string) => string | undefined };
    prisma: {
      learningEvent: {
        deleteMany: (args: { where: Record<string, unknown> }) => Promise<{ count: number }>;
      };
    };
    maintenanceQueue: {
      upsertJobScheduler: (
        id: string,
        repeat: { pattern: string },
        template: { name: string; data: unknown; opts: unknown },
      ) => Promise<void>;
    };
  };

  mutable.logger = {
    log: (m: string) => loggedMessages.push(`log:${m}`),
    warn: (m: string) => loggedMessages.push(`warn:${m}`),
    error: (m: string) => loggedMessages.push(`error:${m}`),
  };
  mutable.config = {
    get: (key: string) => options.configValues?.[key],
  };
  mutable.prisma = {
    learningEvent: {
      deleteMany: async (args) => {
        purgeWhereCalls.push(args.where);
        return { count: options.deletedCount ?? 42 };
      },
    },
  };
  mutable.maintenanceQueue = {
    upsertJobScheduler: async (id, repeat, template) => {
      scheduledCalls.push({ id, repeat, template });
    },
  };

  return { service, scheduledCalls, purgeWhereCalls, loggedMessages };
}

void test('registerScheduledJobs registers idempotent repeat jobs with explicit retention settings', async () => {
  const { service, scheduledCalls } = createWorkerHarness({
    configValues: {
      RECO_REFRESH_CRON: '15 2 * * *',
    },
  });

  await service.registerScheduledJobs();

  assert.equal(scheduledCalls.length, 3);
  assert.deepEqual(
    scheduledCalls.map((c) => c.id),
    ['nightly-reco-refresh', 'weekly-email-digest', 'stale-event-purge'],
  );
  assert.equal(scheduledCalls[0].repeat.pattern, '15 2 * * *');
  assert.equal(scheduledCalls[1].repeat.pattern, '0 9 * * 1');
  assert.equal(scheduledCalls[2].repeat.pattern, '0 3 * * *');
  for (const call of scheduledCalls) {
    assert.deepEqual(call.template.opts, JOB_RETENTION_POLICY);
  }
});

void test('runWeeklyEmailDigest acts as documented no-op stub when mail provider is unconfigured', async () => {
  const { service, loggedMessages } = createWorkerHarness();
  const result = await service.runWeeklyEmailDigest();
  assert.deepEqual(result, { status: 'stub-noop', recipientCount: 0 });
  assert.ok(loggedMessages.some((m) => m.includes('no mail provider configured')));
});

void test('runStaleEventPurge deletes events older than configured EVENT_RETENTION_DAYS', async () => {
  const { service, purgeWhereCalls } = createWorkerHarness({
    configValues: { EVENT_RETENTION_DAYS: '30' },
    deletedCount: 17,
  });

  const now = new Date('2026-12-04T00:00:00.000Z');
  const result = await service.runStaleEventPurge(now);

  assert.equal(result.deletedCount, 17);
  assert.equal(result.retentionDays, 30);
  assert.equal(result.cutoffIso, '2026-11-04T00:00:00.000Z');
  assert.equal(purgeWhereCalls.length, 1);
  assert.deepEqual(purgeWhereCalls[0], {
    createdAt: { lt: new Date('2026-11-04T00:00:00.000Z') },
  });
});

void test('runNightlyRecoRefresh posts to /internal/refresh and throws/logs on failure', async () => {
  const { service, loggedMessages } = createWorkerHarness({
    configValues: {
      RECO_SERVICE_URL: 'http://reco.internal:8000',
      RECO_INTERNAL_KEY: 'test-internal-key',
    },
  });

  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedKey = '';

  try {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedKey = (init?.headers as Record<string, string>)['X-Internal-Service-Key'];
      return new Response(JSON.stringify({ status: 'refreshed', courses: 7 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const okResult = await service.processMaintenanceJob({
      id: 'job-1',
      name: 'nightly-reco-refresh',
      data: { task: 'nightly-reco-refresh' },
    });
    assert.equal(capturedUrl, 'http://reco.internal:8000/internal/refresh');
    assert.equal(capturedKey, 'test-internal-key');
    assert.deepEqual(okResult, { status: 'refreshed', courses: 7 });

    globalThis.fetch = (async () =>
      new Response('Service unavailable', { status: 503 })) as typeof fetch;

    await assert.rejects(
      () => service.runNightlyRecoRefresh(),
      /Nightly reco refresh failed with HTTP 503/,
    );
    assert.ok(loggedMessages.some((m) => m.startsWith('error:Nightly reco refresh failed')));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
