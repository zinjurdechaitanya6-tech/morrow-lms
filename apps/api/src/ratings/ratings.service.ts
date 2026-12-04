import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { LearningEventType, Prisma, Role } from '@prisma/client';
import { AuthUser } from '../common/types/auth-user.type';
import { PrismaService } from '../prisma/prisma.service';
import { SyncQueueService } from '../workers/sync-queue.service';
import { CreateRatingDto, ListRatingsQueryDto, UpdateRatingDto } from './dto/ratings.dto';

@Injectable()
export class RatingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly syncQueue: SyncQueueService,
  ) {}

  async listCourseRatings(
    courseId: string,
    query: ListRatingsQueryDto,
    viewer: AuthUser | null = null,
  ) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: {
        id: true,
        avgRating: true,
        ratingCount: true,
        isPublished: true,
        archivedAt: true,
        instructorId: true,
      },
    });
    if (!course) {
      throw new NotFoundException('Course not found');
    }

    const isOwnerOrAdmin =
      viewer !== null && (viewer.role === Role.ADMIN || course.instructorId === viewer.id);
    let isEnrolled = false;
    if (!isOwnerOrAdmin && viewer !== null && course.archivedAt !== null) {
      const enrollment = await this.prisma.enrollment.findUnique({
        where: { userId_courseId: { userId: viewer.id, courseId } },
        select: { id: true },
      });
      isEnrolled = Boolean(enrollment);
    }

    if (
      !isOwnerOrAdmin &&
      !(course.archivedAt !== null && isEnrolled) &&
      (!course.isPublished || course.archivedAt !== null)
    ) {
      throw new NotFoundException('Course not found');
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 10;

    const [items, total] = await this.prisma.$transaction([
      this.prisma.rating.findMany({
        where: { courseId },
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          user: { select: { id: true, name: true } },
        },
      }),
      this.prisma.rating.count({ where: { courseId } }),
    ]);

    return {
      avgRating: course.avgRating,
      ratingCount: course.ratingCount,
      items,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    };
  }

  async upsertRating(courseId: string, dto: CreateRatingDto, user: AuthUser) {
    this.assertScoreBounds(dto.score);

    const enrollment = await this.prisma.enrollment.findUnique({
      where: { userId_courseId: { userId: user.id, courseId } },
      select: { id: true },
    });
    if (!enrollment) {
      throw new ForbiddenException('You must be enrolled in this course to rate it');
    }

    const rating = await this.prisma.$transaction(async (tx) => {
      const upserted = await tx.rating.upsert({
        where: { userId_courseId: { userId: user.id, courseId } },
        update: {
          score: dto.score,
          ...(dto.review !== undefined ? { review: dto.review.trim() } : {}),
        },
        create: {
          userId: user.id,
          courseId,
          score: dto.score,
          review: dto.review?.trim(),
        },
      });

      await this.recalculateCourseRating(tx, courseId);

      await tx.learningEvent.create({
        data: {
          userId: user.id,
          courseId,
          eventType: LearningEventType.RATE,
          metadata: { score: dto.score },
        },
      });

      return upserted;
    });

    await Promise.all([
      this.syncQueue.enqueueCourseSync(courseId, 'upsert'),
      this.syncQueue.enqueueRecoEvent({
        userId: user.id,
        courseId,
        eventType: LearningEventType.RATE,
      }),
    ]);

    return rating;
  }

  async updateRating(id: string, dto: UpdateRatingDto, user: AuthUser) {
    if (dto.score !== undefined) {
      this.assertScoreBounds(dto.score);
    }

    const existing = await this.prisma.rating.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Rating not found');
    }
    if (existing.userId !== user.id) {
      throw new ForbiddenException('You can only update your own ratings');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.rating.update({
        where: { id },
        data: {
          ...(dto.score !== undefined ? { score: dto.score } : {}),
          ...(dto.review !== undefined ? { review: dto.review.trim() } : {}),
        },
      });

      await this.recalculateCourseRating(tx, existing.courseId);
      return row;
    });

    await this.syncQueue.enqueueCourseSync(existing.courseId, 'upsert');
    return updated;
  }

  async deleteRating(id: string, user: AuthUser): Promise<void> {
    const existing = await this.prisma.rating.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Rating not found');
    }
    if (existing.userId !== user.id && user.role !== Role.ADMIN) {
      throw new ForbiddenException('You can only delete your own ratings');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.rating.delete({ where: { id } });
      await this.recalculateCourseRating(tx, existing.courseId);
    });
    await this.syncQueue.enqueueCourseSync(existing.courseId, 'upsert');
  }

  private assertScoreBounds(score: number): void {
    if (!Number.isInteger(score) || score < 1 || score > 5) {
      throw new BadRequestException('Rating score must be an integer between 1 and 5');
    }
  }

  private async recalculateCourseRating(
    tx: Prisma.TransactionClient,
    courseId: string,
  ): Promise<void> {
    const agg = await tx.rating.aggregate({
      where: { courseId },
      _avg: { score: true },
      _count: { score: true },
    });

    const avgRating = agg._avg.score ? Number(agg._avg.score.toFixed(2)) : 0;
    await tx.course.update({
      where: { id: courseId },
      data: {
        avgRating,
        ratingCount: agg._count.score,
      },
    });
  }
}
