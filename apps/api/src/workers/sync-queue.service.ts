import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job, Queue, Worker } from 'bullmq';
import { MeiliSearch } from 'meilisearch';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

export interface SearchSyncJobData {
  action: 'upsert' | 'remove';
  courseId: string;
}

export interface RecoSyncJobData {
  userId: string;
  courseId: string;
  eventType: string;
  lessonId?: string;
}

export type MaintenanceTaskType =
  | 'nightly-reco-refresh'
  | 'weekly-email-digest'
  | 'stale-event-purge';

export interface MaintenanceJobData {
  task: MaintenanceTaskType;
}

export const JOB_RETENTION_POLICY = {
  removeOnComplete: { count: 50 },
  removeOnFail: { count: 100 },
  attempts: 3,
  backoff: { type: 'exponential' as const, delay: 5000 },
};

@Injectable()
export class SyncQueueService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SyncQueueService.name);
  private readonly searchQueue: Queue<SearchSyncJobData>;
  private readonly recoQueue: Queue<RecoSyncJobData>;
  private readonly maintenanceQueue: Queue<MaintenanceJobData>;
  private searchWorker?: Worker<SearchSyncJobData>;
  private recoWorker?: Worker<RecoSyncJobData>;
  private maintenanceWorker?: Worker<MaintenanceJobData>;
  private readonly meili: MeiliSearch;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {
    const redisUrl = new URL(this.config.get<string>('REDIS_URL') || 'redis://localhost:6379');
    const connection = {
      host: redisUrl.hostname,
      port: Number(redisUrl.port || 6379),
      ...(redisUrl.password ? { password: redisUrl.password } : {}),
    };

    this.searchQueue = new Queue<SearchSyncJobData>('search-sync', { connection });
    this.recoQueue = new Queue<RecoSyncJobData>('reco-sync', { connection });
    this.maintenanceQueue = new Queue<MaintenanceJobData>('maintenance-jobs', { connection });

    this.meili = new MeiliSearch({
      host: this.config.get<string>('MEILI_HOST') || 'http://localhost:7700',
      apiKey: this.config.get<string>('MEILI_MASTER_KEY') || 'change_me_master_key',
    });

    this.searchWorker = new Worker<SearchSyncJobData>(
      'search-sync',
      (job) => this.processSearchJob(job),
      { connection },
    );
    this.searchWorker.on('failed', (job, err) => {
      this.logger.warn(`search-sync job ${job?.id} failed: ${err.message}`);
    });

    this.recoWorker = new Worker<RecoSyncJobData>(
      'reco-sync',
      (job) => this.processRecoJob(job),
      { connection },
    );
    this.recoWorker.on('failed', (job, err) => {
      this.logger.warn(`reco-sync job ${job?.id} failed: ${err.message}`);
    });

    this.maintenanceWorker = new Worker<MaintenanceJobData>(
      'maintenance-jobs',
      (job) => this.processMaintenanceJob(job),
      { connection },
    );
    this.maintenanceWorker.on('failed', (job, err) => {
      this.logger.error(
        `maintenance-jobs job ${job?.id} (${job?.name}) failed: ${err.message}`,
      );
    });
  }

  onModuleInit(): void {
    this.logger.log('BullMQ search-sync, reco-sync, and maintenance-jobs workers initialized');
    void this.registerScheduledJobs().catch((err: unknown) => {
      this.logger.warn(
        `Failed to register scheduled maintenance jobs: ${(err as Error).message}`,
      );
    });
  }

  async registerScheduledJobs(): Promise<void> {
    const recoRefreshCron =
      this.config.get<string>('RECO_REFRESH_CRON') || '0 2 * * *';
    const weeklyDigestCron =
      this.config.get<string>('WEEKLY_DIGEST_CRON') || '0 9 * * 1';
    const stalePurgeCron =
      this.config.get<string>('STALE_EVENT_PURGE_CRON') || '0 3 * * *';

    const schedules: Array<{ id: MaintenanceTaskType; pattern: string }> = [
      { id: 'nightly-reco-refresh', pattern: recoRefreshCron },
      { id: 'weekly-email-digest', pattern: weeklyDigestCron },
      { id: 'stale-event-purge', pattern: stalePurgeCron },
    ];

    for (const schedule of schedules) {
      await this.maintenanceQueue.upsertJobScheduler(
        schedule.id,
        { pattern: schedule.pattern },
        {
          name: schedule.id,
          data: { task: schedule.id },
          opts: JOB_RETENTION_POLICY,
        },
      );
    }
  }

  async enqueueCourseSync(courseId: string, action: 'upsert' | 'remove' = 'upsert'): Promise<void> {
    try {
      await this.searchQueue.add(
        action === 'upsert' ? 'upsert-course' : 'remove-course',
        { action, courseId },
        { removeOnComplete: 100, removeOnFail: 100 },
      );
    } catch (err) {
      this.logger.warn(`Failed to enqueue search-sync for ${courseId}: ${(err as Error).message}`);
    }
  }

  async enqueueRecoEvent(data: RecoSyncJobData): Promise<void> {
    // Immediately invalidate user recommendation caches so subsequent reads stay fresh
    await this.redis.delCacheKeys(
      `reco:user:${data.userId}`,
      `reco:skillgap:${data.userId}`,
      `reco:similar:${data.courseId}`,
    );

    try {
      await this.recoQueue.add('learning-event', data, {
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: 200,
        removeOnFail: 100,
      });
    } catch (err) {
      this.logger.warn(`Failed to enqueue reco-sync event: ${(err as Error).message}`);
    }
  }

  async processMaintenanceJob(job: Pick<Job<MaintenanceJobData>, 'id' | 'name' | 'data'>): Promise<unknown> {
    switch (job.data.task) {
      case 'nightly-reco-refresh':
        return this.runNightlyRecoRefresh();
      case 'weekly-email-digest':
        return this.runWeeklyEmailDigest();
      case 'stale-event-purge':
        return this.runStaleEventPurge();
      default:
        this.logger.warn(`Unknown maintenance task received: ${String(job.data.task)}`);
        return { status: 'ignored' };
    }
  }

  async runNightlyRecoRefresh(): Promise<{ status: string; courses?: number }> {
    const recoUrl = this.config.get<string>('RECO_SERVICE_URL') || 'http://localhost:8000';
    const internalKey =
      this.config.get<string>('RECO_INTERNAL_KEY') ||
      'dev_only_internal_service_key_not_for_production';
    const timeoutMs = Number(this.config.get<string>('RECO_TIMEOUT_MS') || '5000');

    const res = await fetch(`${recoUrl}/internal/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Service-Key': internalKey,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      const responseText = await res.text().catch(() => '');
      const message = `Nightly reco refresh failed with HTTP ${res.status}${
        responseText ? `: ${responseText}` : ''
      }`;
      this.logger.error(message);
      throw new Error(message);
    }

    const body = (await res.json()) as { status?: string; courses?: number };
    this.logger.log(`Nightly reco refresh completed (${body.courses ?? 0} courses)`);
    return { status: body.status ?? 'refreshed', courses: body.courses };
  }

  async runWeeklyEmailDigest(): Promise<{ status: string; recipientCount: number }> {
    const mailProviderUrl = this.config.get<string>('MAIL_PROVIDER_URL');
    const smtpHost = this.config.get<string>('SMTP_HOST');

    if (!mailProviderUrl && !smtpHost) {
      this.logger.log('Weekly email digest skipped (stub): no mail provider configured');
      return { status: 'stub-noop', recipientCount: 0 };
    }

    // Mail provider integration hook: intentionally a no-op stub until provider credentials are wired.
    this.logger.log('Weekly email digest stub invoked with configured mail provider');
    return { status: 'stub-noop', recipientCount: 0 };
  }

  async runStaleEventPurge(now: Date = new Date()): Promise<{
    deletedCount: number;
    retentionDays: number;
    cutoffIso: string;
  }> {
    const rawDays = Number(this.config.get<string>('EVENT_RETENTION_DAYS') || '90');
    const retentionDays = Number.isFinite(rawDays) && rawDays >= 1 ? Math.floor(rawDays) : 90;
    const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);

    const result = await this.prisma.learningEvent.deleteMany({
      where: {
        createdAt: {
          lt: cutoff,
        },
      },
    });

    this.logger.log(
      `Stale event purge deleted ${result.count} events older than ${retentionDays} days`,
    );
    return {
      deletedCount: result.count,
      retentionDays,
      cutoffIso: cutoff.toISOString(),
    };
  }

  private async processSearchJob(job: Job<SearchSyncJobData>): Promise<void> {
    const index = this.meili.index('courses');
    if (job.data.action === 'remove') {
      await index.deleteDocument(job.data.courseId);
      return;
    }

    const course = await this.prisma.course.findUnique({
      where: { id: job.data.courseId },
      include: {
        instructor: { select: { name: true } },
        tags: { include: { tag: true } },
        skills: { include: { skill: true } },
      },
    });

    if (!course || !course.isPublished || course.archivedAt !== null) {
      await index.deleteDocument(job.data.courseId);
      return;
    }

    await index.addDocuments([
      {
        id: course.id,
        slug: course.slug,
        title: course.title,
        description: course.description,
        category: course.category,
        level: course.level,
        durationMinutes: course.durationMinutes,
        coverColor: course.coverColor,
        coverImage: course.coverImage,
        icon: course.icon,
        avgRating: course.avgRating,
        ratingCount: course.ratingCount,
        enrollmentCount: course.enrollmentCount,
        isPublished: course.isPublished,
        instructorName: course.instructor.name,
        tags: course.tags.map((t) => t.tag.name),
        skills: course.skills.map((s) => s.skill.name),
        createdAt: course.createdAt.getTime(),
      },
    ]);
  }

  private async processRecoJob(job: Job<RecoSyncJobData>): Promise<void> {
    await this.redis.delCacheKeys(
      `reco:user:${job.data.userId}`,
      `reco:skillgap:${job.data.userId}`,
      `reco:similar:${job.data.courseId}`,
    );

    const recoUrl = this.config.get<string>('RECO_SERVICE_URL') || 'http://localhost:8000';
    const internalKey =
      this.config.get<string>('RECO_INTERNAL_KEY') ||
      'dev_only_internal_service_key_not_for_production';
    const timeoutMs = Number(this.config.get<string>('RECO_TIMEOUT_MS') || '600');

    const res = await fetch(`${recoUrl}/internal/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Service-Key': internalKey,
      },
      body: JSON.stringify({ events: [job.data] }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      const responseText = await res.text().catch(() => '');
      this.logger.warn(
        `Reco /internal/events returned HTTP ${res.status}${responseText ? `: ${responseText}` : ''}`,
      );
      throw new Error(`Reco /internal/events failed with HTTP ${res.status}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([
      this.searchWorker?.close(),
      this.recoWorker?.close(),
      this.maintenanceWorker?.close(),
      this.searchQueue.close(),
      this.recoQueue.close(),
      this.maintenanceQueue.close(),
    ]);
  }
}
