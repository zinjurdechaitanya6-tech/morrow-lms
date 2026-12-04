import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { LearningEventType, LessonType, Role } from '@prisma/client';
import { AuthUser } from '../common/types/auth-user.type';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { SyncQueueService } from '../workers/sync-queue.service';
import {
  computeRequiredVideoSeconds,
  evaluateAndFinalizeCourseCompletion,
} from './course-completion.util';
import { RecordProgressEventDto } from './dto/progress.dto';

@Injectable()
export class ProgressService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly syncQueue: SyncQueueService,
  ) {}

  async getMyProgress(userId: string) {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const [enrollments, weeklyWatchEvents, skills, lastWatchEvent] = await Promise.all([
      this.prisma.enrollment.findMany({
        where: { userId },
        include: {
          course: {
            select: {
              id: true,
              title: true,
              slug: true,
              modules: { include: { lessons: { select: { id: true } } } },
            },
          },
          lessonProgress: {
            where: { completed: true },
            select: { lessonId: true },
          },
        },
      }),
      this.prisma.learningEvent.findMany({
        where: {
          userId,
          eventType: { in: [LearningEventType.WATCH, LearningEventType.COMPLETE] },
          createdAt: { gte: sevenDaysAgo },
        },
        select: { metadata: true },
      }),
      this.prisma.userSkill.findMany({
        where: { userId },
        include: { skill: true },
        orderBy: { acquiredAt: 'desc' },
      }),
      this.prisma.learningEvent.findFirst({
        where: {
          userId,
          eventType: { in: [LearningEventType.WATCH, LearningEventType.COMPLETE] },
          course: { isPublished: true, archivedAt: null },
        },
        orderBy: { createdAt: 'desc' },
        select: {
          course: {
            select: { id: true, title: true },
          },
        },
      }),
    ]);

    const weeklyWatchedSeconds = weeklyWatchEvents.reduce((sum, ev) => {
      const meta = ev.metadata as { watchedSecondsDelta?: unknown } | null;
      const delta = typeof meta?.watchedSecondsDelta === 'number' ? meta.watchedSecondsDelta : 0;
      return sum + Math.max(0, delta);
    }, 0);

    return {
      weeklyLearningMinutes: Math.round(weeklyWatchedSeconds / 60),
      lastWatchedCourse: lastWatchEvent?.course ?? null,
      courses: enrollments.map((e) => {
        const totalLessons = e.course.modules.reduce((sum, m) => sum + m.lessons.length, 0);
        const completedLessons = e.lessonProgress.length;
        return {
          courseId: e.courseId,
          title: e.course.title,
          slug: e.course.slug,
          status: e.status,
          completedLessons,
          totalLessons,
          progressPercent:
            totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0,
        };
      }),
      skills: skills.map((s) => ({
        id: s.skill.id,
        slug: s.skill.slug,
        name: s.skill.name,
        source: s.source,
        acquiredAt: s.acquiredAt,
      })),
    };
  }

  async getCourseProgress(userId: string, courseId: string) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { userId_courseId: { userId, courseId } },
      include: {
        course: {
          include: {
            modules: {
              orderBy: { order: 'asc' },
              include: {
                lessons: {
                  orderBy: { order: 'asc' },
                  select: {
                    id: true,
                    title: true,
                    order: true,
                    type: true,
                    durationSeconds: true,
                    quiz: { select: { id: true } },
                  },
                },
              },
            },
          },
        },
        lessonProgress: true,
      },
    });

    if (!enrollment) {
      throw new ForbiddenException('You are not enrolled in this course');
    }

    const progressByLesson = new Map(
      enrollment.lessonProgress.map((lp) => [lp.lessonId, lp]),
    );
    const allLessons = enrollment.course.modules.flatMap((m) => m.lessons);
    const quizIds = allLessons.map((l) => l.quiz?.id).filter((id): id is string => Boolean(id));
    const passedQuizIds = new Set<string>();
    const [passedAttempts, certificate] = await Promise.all([
      quizIds.length > 0
        ? this.prisma.quizAttempt.findMany({
            where: { userId, quizId: { in: quizIds }, passed: true },
            select: { quizId: true },
          })
        : Promise.resolve([]),
      this.prisma.certificate.findUnique({
        where: { userId_courseId: { userId, courseId } },
      }),
    ]);
    for (const a of passedAttempts) {
      passedQuizIds.add(a.quizId);
    }

    const completedLessons = allLessons.filter((l) => progressByLesson.get(l.id)?.completed).length;

    return {
      enrollmentId: enrollment.id,
      courseId,
      status: enrollment.status,
      completedLessons,
      totalLessons: allLessons.length,
      progressPercent:
        allLessons.length > 0 ? Math.round((completedLessons / allLessons.length) * 100) : 0,
      certificate,
      lessons: allLessons.map((l) => {
        const lp = progressByLesson.get(l.id);
        return {
          lessonId: l.id,
          title: l.title,
          type: l.type,
          durationSeconds: l.durationSeconds,
          hasQuiz: Boolean(l.quiz),
          quizPassed: l.quiz ? passedQuizIds.has(l.quiz.id) : true,
          watchedSeconds: lp?.watchedSeconds ?? 0,
          completed: lp?.completed ?? false,
          completedAt: lp?.completedAt ?? null,
        };
      }),
    };
  }

  async recordProgressEvent(userId: string, dto: RecordProgressEventDto) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { userId_courseId: { userId, courseId: dto.courseId } },
      select: { id: true, courseId: true, status: true },
    });

    if (!enrollment) {
      throw new ForbiddenException('You must be enrolled in this course to record progress');
    }

    let lessonMeta: { type: LessonType; durationSeconds: number } | null = null;

    if (dto.lessonId) {
      const lesson = await this.prisma.lesson.findUnique({
        where: { id: dto.lessonId },
        select: {
          id: true,
          type: true,
          durationSeconds: true,
          module: { select: { courseId: true } },
        },
      });
      if (!lesson) {
        throw new NotFoundException('Lesson not found');
      }
      // Enforce application-level invariant: progress lesson must belong to enrollment's course
      if (lesson.module.courseId !== enrollment.courseId) {
        throw new BadRequestException(
          'Lesson does not belong to the enrolled course',
        );
      }
      lessonMeta = { type: lesson.type, durationSeconds: lesson.durationSeconds };
    } else if (dto.eventType === 'COMPLETE') {
      throw new BadRequestException('lessonId is required when eventType is COMPLETE');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      let lessonProgress = null;
      const watchDelta = dto.watchedSeconds ?? 0;
      let persistedEventType: LearningEventType =
        dto.eventType === 'COMPLETE' ? LearningEventType.COMPLETE : LearningEventType.WATCH;

      if (dto.lessonId && lessonMeta) {
        const existingProgress = await tx.lessonProgress.findUnique({
          where: {
            enrollmentId_lessonId: {
              enrollmentId: enrollment.id,
              lessonId: dto.lessonId,
            },
          },
        });

        const alreadyCompleted = Boolean(existingProgress?.completed);
        const nextWatched = (existingProgress?.watchedSeconds ?? 0) + watchDelta;
        const requiredVideoSeconds =
          lessonMeta.type === LessonType.VIDEO
            ? computeRequiredVideoSeconds(lessonMeta.durationSeconds)
            : 0;

        if (
          dto.eventType === 'COMPLETE' &&
          lessonMeta.type === LessonType.VIDEO &&
          requiredVideoSeconds > 0 &&
          nextWatched < requiredVideoSeconds
        ) {
          throw new BadRequestException(
            `Watch at least 90% (${requiredVideoSeconds}s) of this video lesson before completing it`,
          );
        }

        const reachedVideoThreshold =
          lessonMeta.type === LessonType.VIDEO &&
          requiredVideoSeconds > 0 &&
          nextWatched >= requiredVideoSeconds;

        const isCompletingNow =
          !alreadyCompleted &&
          (reachedVideoThreshold ||
            (dto.eventType === 'COMPLETE' &&
              (lessonMeta.type !== LessonType.VIDEO || requiredVideoSeconds === 0)));

        persistedEventType = isCompletingNow
          ? LearningEventType.COMPLETE
          : LearningEventType.WATCH;

        const nextCompleted = alreadyCompleted || isCompletingNow;

        lessonProgress = await tx.lessonProgress.upsert({
          where: {
            enrollmentId_lessonId: {
              enrollmentId: enrollment.id,
              lessonId: dto.lessonId,
            },
          },
          update: {
            watchedSeconds: { increment: watchDelta },
            ...(isCompletingNow
              ? {
                  completed: true,
                  completedAt: existingProgress?.completedAt ?? new Date(),
                }
              : {}),
          },
          create: {
            enrollmentId: enrollment.id,
            lessonId: dto.lessonId,
            watchedSeconds: watchDelta,
            completed: nextCompleted,
            completedAt: nextCompleted ? new Date() : null,
          },
        });
      }

      await tx.learningEvent.create({
        data: {
          userId,
          courseId: dto.courseId,
          lessonId: dto.lessonId ?? null,
          eventType: persistedEventType,
          metadata: { watchedSecondsDelta: watchDelta },
        },
      });

      const completion = await evaluateAndFinalizeCourseCompletion(tx, {
        userId,
        courseId: dto.courseId,
        enrollmentId: enrollment.id,
        currentStatus: enrollment.status,
      });

      return {
        lessonProgress,
        ...completion,
        persistedEventType,
      };
    });

    await this.syncQueue.enqueueRecoEvent({
      userId,
      courseId: dto.courseId,
      lessonId: dto.lessonId,
      eventType: result.persistedEventType,
    });
    return {
      lessonProgress: result.lessonProgress,
      completedLessons: result.completedLessons,
      totalLessons: result.totalLessons,
      courseCompleted: result.courseCompleted,
      certificate: result.certificate,
    };
  }

  async listCertificates(userId: string) {
    const items = await this.prisma.certificate.findMany({
      where: { userId },
      orderBy: { issuedAt: 'desc' },
      include: {
        course: {
          select: {
            id: true,
            title: true,
            slug: true,
            category: true,
            instructor: { select: { id: true, name: true } },
          },
        },
      },
    });
    return { items };
  }

  async getCertificateById(id: string, user: AuthUser) {
    const certificate = await this.prisma.certificate.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, name: true, email: true } },
        course: {
          select: {
            id: true,
            title: true,
            slug: true,
            category: true,
            instructor: { select: { id: true, name: true } },
          },
        },
      },
    });

    if (!certificate) {
      throw new NotFoundException('Certificate not found');
    }
    if (certificate.userId !== user.id && user.role !== Role.ADMIN) {
      throw new ForbiddenException('You do not have access to this certificate');
    }

    return certificate;
  }
}
