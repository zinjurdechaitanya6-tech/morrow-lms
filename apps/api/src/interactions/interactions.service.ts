import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { LearningEventType, Role } from '@prisma/client';
import { AuthUser } from '../common/types/auth-user.type';
import { PrismaService } from '../prisma/prisma.service';
import { SyncQueueService } from '../workers/sync-queue.service';
import { RecordImpressionsDto, RecordInteractionDto } from './dto/interactions.dto';

@Injectable()
export class InteractionsService {
  private readonly logger = new Logger(InteractionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly syncQueue: SyncQueueService,
  ) {}

  async recordView(user: AuthUser, dto: RecordInteractionDto) {
    const course = await this.prisma.course.findUnique({
      where: { id: dto.courseId },
      select: { id: true, isPublished: true, archivedAt: true, instructorId: true },
    });

    if (!course) {
      throw new NotFoundException('Course not found');
    }

    const isOwnerOrAdmin = user.role === Role.ADMIN || course.instructorId === user.id;
    if (!isOwnerOrAdmin && (!course.isPublished || course.archivedAt !== null)) {
      const enrollment = await this.prisma.enrollment.findUnique({
        where: { userId_courseId: { userId: user.id, courseId: dto.courseId } },
        select: { id: true },
      });
      if (!enrollment) {
        throw new NotFoundException('Course not found');
      }
    }

    const eventType = dto.eventType as LearningEventType;
    const metadata: Record<string, string> = {};
    if (dto.placement) metadata.placement = dto.placement;
    if (dto.source) metadata.source = dto.source;

    const event = await this.prisma.learningEvent.create({
      data: {
        userId: user.id,
        courseId: dto.courseId,
        eventType,
        metadata: Object.keys(metadata).length > 0 ? metadata : undefined,
      },
      select: {
        id: true,
        courseId: true,
        eventType: true,
        createdAt: true,
      },
    });

    if (eventType === LearningEventType.VIEW) {
      // Enqueue recommender sync asynchronously so Redis/queue latency never blocks the response
      void this.syncQueue
        .enqueueRecoEvent({
          userId: user.id,
          courseId: dto.courseId,
          eventType: LearningEventType.VIEW,
        })
        .catch((err: unknown) => {
          this.logger.warn(`Failed to enqueue VIEW reco-sync: ${(err as Error).message}`);
        });
    }

    return {
      accepted: true,
      event,
    };
  }

  async recordImpressions(user: AuthUser, dto: RecordImpressionsDto) {
    const uniqueCourseIds = Array.from(new Set(dto.courseIds));
    const visibleCourses = await this.prisma.course.findMany({
      where: {
        id: { in: uniqueCourseIds },
        isPublished: true,
        archivedAt: null,
      },
      select: { id: true },
    });

    if (visibleCourses.length === 0) {
      return { accepted: true, count: 0 };
    }

    const result = await this.prisma.learningEvent.createMany({
      data: visibleCourses.map((course) => ({
        userId: user.id,
        courseId: course.id,
        eventType: LearningEventType.RECO_IMPRESSION,
        metadata: { placement: dto.placement },
      })),
    });

    return {
      accepted: true,
      count: result.count,
    };
  }
}
