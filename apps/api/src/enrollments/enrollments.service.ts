import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { LearningEventType, Role } from '@prisma/client';
import { AuthUser } from '../common/types/auth-user.type';
import { PrismaService } from '../prisma/prisma.service';
import { SyncQueueService } from '../workers/sync-queue.service';

@Injectable()
export class EnrollmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly syncQueue: SyncQueueService,
  ) {}

  async enroll(user: AuthUser, courseId: string) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, isPublished: true, archivedAt: true, instructorId: true },
    });

    if (!course) {
      throw new NotFoundException('Course not found');
    }
    if (course.archivedAt !== null) {
      throw new BadRequestException('Archived courses cannot accept new enrollments');
    }
    if (!course.isPublished && user.role !== Role.ADMIN && course.instructorId !== user.id) {
      throw new NotFoundException('Course not found');
    }

    const existing = await this.prisma.enrollment.findUnique({
      where: { userId_courseId: { userId: user.id, courseId } },
    });
    if (existing) {
      return existing;
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const enrollment = await tx.enrollment.create({
        data: { userId: user.id, courseId },
      });

      await tx.course.update({
        where: { id: courseId },
        data: { enrollmentCount: { increment: 1 } },
      });

      await tx.learningEvent.create({
        data: {
          userId: user.id,
          courseId,
          eventType: LearningEventType.ENROLL,
        },
      });

      return enrollment;
    });

    await Promise.all([
      this.syncQueue.enqueueCourseSync(courseId, 'upsert'),
      this.syncQueue.enqueueRecoEvent({
        userId: user.id,
        courseId,
        eventType: LearningEventType.ENROLL,
      }),
    ]);

    return created;
  }

  async listMyEnrollments(userId: string) {
    const enrollments = await this.prisma.enrollment.findMany({
      where: { userId },
      orderBy: { enrolledAt: 'desc' },
      include: {
        course: {
          include: {
            instructor: { select: { id: true, name: true, headline: true } },
            modules: {
              include: {
                lessons: { select: { id: true } },
              },
            },
          },
        },
        lessonProgress: {
          where: { completed: true },
          select: { lessonId: true },
        },
      },
    });

    return {
      items: enrollments.map((e) => {
        const totalLessons = e.course.modules.reduce((sum, m) => sum + m.lessons.length, 0);
        const completedLessons = e.lessonProgress.length;
        const progressPercent =
          totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0;

        return {
          id: e.id,
          status: e.status,
          enrolledAt: e.enrolledAt,
          completedAt: e.completedAt,
          progressPercent,
          completedLessons,
          totalLessons,
          course: {
            id: e.course.id,
            slug: e.course.slug,
            title: e.course.title,
            category: e.course.category,
            level: e.course.level,
            durationMinutes: e.course.durationMinutes,
            coverColor: e.course.coverColor,
            coverImage: e.course.coverImage,
            icon: e.course.icon,
            instructor: e.course.instructor,
          },
        };
      }),
    };
  }

  async getEnrollmentForCourse(userId: string, courseId: string) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { userId_courseId: { userId, courseId } },
      include: {
        course: {
          include: {
            modules: {
              include: { lessons: { select: { id: true } } },
            },
          },
        },
        lessonProgress: {
          where: { completed: true },
          select: { lessonId: true },
        },
      },
    });

    if (!enrollment) {
      throw new NotFoundException('Enrollment not found');
    }

    const totalLessons = enrollment.course.modules.reduce(
      (sum, m) => sum + m.lessons.length,
      0,
    );
    const completedLessons = enrollment.lessonProgress.length;
    const progressPercent =
      totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0;

    return {
      id: enrollment.id,
      userId: enrollment.userId,
      courseId: enrollment.courseId,
      status: enrollment.status,
      enrolledAt: enrollment.enrolledAt,
      completedAt: enrollment.completedAt,
      completedLessons,
      totalLessons,
      progressPercent,
    };
  }
}
