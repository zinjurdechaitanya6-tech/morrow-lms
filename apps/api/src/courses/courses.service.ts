import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CourseLevel, LearningEventType, Prisma, Role } from '@prisma/client';
import { AuthUser } from '../common/types/auth-user.type';
import { PrismaService } from '../prisma/prisma.service';
import { SyncQueueService } from '../workers/sync-queue.service';
import { CreateCourseDto, ListCoursesQueryDto, UpdateCourseDto } from './dto/courses.dto';

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

@Injectable()
export class CoursesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly syncQueue: SyncQueueService,
  ) {}

  async listCourses(query: ListCoursesQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 12;
    const where: Prisma.CourseWhereInput = {
      isPublished: true,
      archivedAt: null,
      ...(query.category ? { category: { equals: query.category, mode: 'insensitive' } } : {}),
      ...(query.level ? { level: query.level } : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.course.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [{ enrollmentCount: 'desc' }, { createdAt: 'desc' }],
        include: {
          instructor: { select: { id: true, name: true, headline: true } },
          tags: { include: { tag: true } },
          skills: { include: { skill: true } },
        },
      }),
      this.prisma.course.count({ where }),
    ]);

    return {
      items: items.map((c) => this.formatCourseSummary(c)),
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    };
  }

  async listManagedCourses(user: AuthUser) {
    const courses = await this.prisma.course.findMany({
      where: user.role === Role.ADMIN ? {} : { instructorId: user.id },
      orderBy: { updatedAt: 'desc' },
      include: {
        instructor: { select: { id: true, name: true, headline: true } },
        tags: { include: { tag: true } },
        skills: { include: { skill: true } },
      },
    });

    return {
      items: courses.map((c) => ({
        ...this.formatCourseSummary(c),
        archivedAt: c.archivedAt,
      })),
    };
  }

  async getCourseById(id: string, viewer: AuthUser | null) {
    const course = await this.prisma.course.findUnique({
      where: { id },
      include: {
        instructor: { select: { id: true, name: true, headline: true } },
        tags: { include: { tag: true } },
        skills: { include: { skill: true } },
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
                isFreePreview: true,
              },
            },
          },
        },
      },
    });

    if (!course) {
      throw new NotFoundException('Course not found');
    }

    let isEnrolled = false;
    let isWishlisted = false;

    if (viewer) {
      const [enrollment, wishlist] = await Promise.all([
        this.prisma.enrollment.findUnique({
          where: { userId_courseId: { userId: viewer.id, courseId: course.id } },
          select: { id: true },
        }),
        this.prisma.wishlistItem.findUnique({
          where: { userId_courseId: { userId: viewer.id, courseId: course.id } },
          select: { courseId: true },
        }),
      ]);
      isEnrolled = Boolean(enrollment);
      isWishlisted = Boolean(wishlist);
    }

    const isOwnerOrAdmin =
      viewer !== null && (viewer.role === Role.ADMIN || course.instructorId === viewer.id);
    const isArchivedAccessibleToEnrolled = course.archivedAt !== null && isEnrolled;

    if (!isOwnerOrAdmin && !isArchivedAccessibleToEnrolled && (!course.isPublished || course.archivedAt !== null)) {
      throw new NotFoundException('Course not found');
    }

    return {
      ...this.formatCourseSummary(course),
      archivedAt: course.archivedAt,
      modules: course.modules,
      isEnrolled,
      isWishlisted,
    };
  }

  async createCourse(dto: CreateCourseDto, user: AuthUser) {
    const baseSlug = slugify(dto.title);
    const uniqueSlug = `${baseSlug}-${Date.now().toString(36)}`;

    const created = await this.prisma.$transaction(async (tx) => {
      const course = await tx.course.create({
        data: {
          slug: uniqueSlug,
          title: dto.title.trim(),
          description: dto.description.trim(),
          category: dto.category.trim(),
          level: dto.level ?? CourseLevel.ALL_LEVELS,
          durationMinutes: dto.durationMinutes,
          coverColor: dto.coverColor,
          coverImage: dto.coverImage,
          icon: dto.icon,
          isPublished: dto.isPublished ?? false,
          instructorId: user.id,
        },
      });

      if (dto.tags?.length) {
        await this.syncCourseTags(tx, course.id, dto.tags);
      }
      if (dto.skills?.length) {
        await this.syncCourseSkills(tx, course.id, dto.skills);
      }

      return tx.course.findUnique({
        where: { id: course.id },
        include: {
          instructor: { select: { id: true, name: true, headline: true } },
          tags: { include: { tag: true } },
          skills: { include: { skill: true } },
        },
      });
    });

    if (created?.isPublished) {
      await this.syncQueue.enqueueCourseSync(created.id, 'upsert');
    }
    return created;
  }

  async updateCourse(id: string, dto: UpdateCourseDto, user: AuthUser) {
    const existing = await this.prisma.course.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Course not found');
    }
    if (user.role !== Role.ADMIN && existing.instructorId !== user.id) {
      throw new ForbiddenException('You can only modify courses you own');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.course.update({
        where: { id },
        data: {
          ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description.trim() } : {}),
          ...(dto.category !== undefined ? { category: dto.category.trim() } : {}),
          ...(dto.level !== undefined ? { level: dto.level } : {}),
          ...(dto.durationMinutes !== undefined ? { durationMinutes: dto.durationMinutes } : {}),
          ...(dto.coverColor !== undefined ? { coverColor: dto.coverColor } : {}),
          ...(dto.coverImage !== undefined ? { coverImage: dto.coverImage } : {}),
          ...(dto.icon !== undefined ? { icon: dto.icon } : {}),
          ...(dto.isPublished !== undefined
            ? {
                isPublished: dto.isPublished,
                ...(dto.isPublished ? { archivedAt: null } : {}),
              }
            : {}),
        },
      });

      if (dto.tags !== undefined) {
        await tx.courseTag.deleteMany({ where: { courseId: id } });
        if (dto.tags.length > 0) {
          await this.syncCourseTags(tx, id, dto.tags);
        }
      }

      if (dto.skills !== undefined) {
        await tx.courseSkill.deleteMany({ where: { courseId: id } });
        if (dto.skills.length > 0) {
          await this.syncCourseSkills(tx, id, dto.skills);
        }
      }

      return tx.course.findUnique({
        where: { id },
        include: {
          instructor: { select: { id: true, name: true, headline: true } },
          tags: { include: { tag: true } },
          skills: { include: { skill: true } },
        },
      });
    });

    await this.syncQueue.enqueueCourseSync(
      id,
      updated?.isPublished && updated.archivedAt === null ? 'upsert' : 'remove',
    );
    return updated;
  }

  async deleteCourse(id: string, user: AuthUser): Promise<void> {
    const existing = await this.prisma.course.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Course not found');
    }
    const isAdmin = user.role === Role.ADMIN;
    const isUnpublishedOwner = existing.instructorId === user.id && !existing.isPublished;
    if (!isAdmin && !isUnpublishedOwner) {
      throw new ForbiddenException('Only admins or owners of unpublished courses can archive courses');
    }

    await this.prisma.course.update({
      where: { id },
      data: {
        isPublished: false,
        archivedAt: existing.archivedAt ?? new Date(),
      },
    });
    await this.syncQueue.enqueueCourseSync(id, 'remove');
  }

  async getWishlist(userId: string) {
    const items = await this.prisma.wishlistItem.findMany({
      where: {
        userId,
        course: { isPublished: true, archivedAt: null },
      },
      orderBy: { createdAt: 'desc' },
      include: {
        course: {
          include: {
            instructor: { select: { id: true, name: true, headline: true } },
            tags: { include: { tag: true } },
            skills: { include: { skill: true } },
          },
        },
      },
    });

    return {
      items: items.map((item) => ({
        addedAt: item.createdAt,
        course: this.formatCourseSummary(item.course),
      })),
    };
  }

  async addToWishlist(userId: string, courseId: string) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, isPublished: true, archivedAt: true },
    });
    if (!course || !course.isPublished || course.archivedAt !== null) {
      throw new NotFoundException('Course not found');
    }

    const existing = await this.prisma.wishlistItem.findUnique({
      where: { userId_courseId: { userId, courseId } },
    });
    if (existing) {
      return existing;
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const item = await tx.wishlistItem.create({
        data: { userId, courseId },
      });
      await tx.learningEvent.create({
        data: { userId, courseId, eventType: LearningEventType.WISHLIST },
      });
      return item;
    });

    await this.syncQueue.enqueueRecoEvent({
      userId,
      courseId,
      eventType: LearningEventType.WISHLIST,
    });

    return created;
  }

  async removeFromWishlist(userId: string, courseId: string): Promise<void> {
    const deleted = await this.prisma.wishlistItem.deleteMany({
      where: { userId, courseId },
    });
    if (deleted.count > 0) {
      await this.syncQueue.enqueueRecoEvent({
        userId,
        courseId,
        eventType: 'WISHLIST_REMOVE',
      });
    }
  }

  private async syncCourseTags(
    tx: Prisma.TransactionClient,
    courseId: string,
    tags: string[],
  ): Promise<void> {
    const unique = [...new Set(tags.map((t) => t.trim()).filter(Boolean))];
    for (const name of unique) {
      const slug = slugify(name);
      const tag = await tx.tag.upsert({
        where: { slug },
        update: {},
        create: { slug, name },
      });
      await tx.courseTag.create({ data: { courseId, tagId: tag.id } });
    }
  }

  private async syncCourseSkills(
    tx: Prisma.TransactionClient,
    courseId: string,
    skills: string[],
  ): Promise<void> {
    const unique = [...new Set(skills.map((s) => s.trim()).filter(Boolean))];
    for (const name of unique) {
      const slug = slugify(name);
      const skill = await tx.skill.upsert({
        where: { slug },
        update: {},
        create: { slug, name },
      });
      await tx.courseSkill.create({ data: { courseId, skillId: skill.id } });
    }
  }

  private formatCourseSummary(course: {
    id: string;
    slug: string;
    title: string;
    description: string;
    category: string;
    level: CourseLevel;
    durationMinutes: number;
    coverColor: string | null;
    coverImage: string | null;
    icon: string | null;
    isPublished: boolean;
    avgRating: number;
    ratingCount: number;
    enrollmentCount: number;
    instructor: { id: string; name: string; headline: string | null };
    tags: Array<{ tag: { name: string; slug: string } }>;
    skills: Array<{ skill: { id: string; name: string; slug: string } }>;
  }) {
    return {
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
      isPublished: course.isPublished,
      avgRating: course.avgRating,
      ratingCount: course.ratingCount,
      enrollmentCount: course.enrollmentCount,
      instructor: course.instructor,
      tags: course.tags.map((t) => t.tag.name),
      skills: course.skills.map((s) => s.skill.name),
    };
  }
}
