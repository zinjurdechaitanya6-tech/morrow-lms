import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LearningEventType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

interface RecoUserItem {
  courseId: string;
  score: number;
  contentScore: number;
  collaborativeScore: number;
  skillGapScore: number;
  reason: string;
}

interface RecoSimilarItem {
  courseId: string;
  score: number;
  reason: string;
}

interface RecoSkillGapItem {
  courseId: string;
  score: number;
  missingSkills: string[];
  reason: string;
}

const RECO_CACHE_TTL_SECONDS = 300;
const RECO_CACHE_FETCH_LIMIT = 50;

@Injectable()
export class RecommendationsService {
  private readonly logger = new Logger(RecommendationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly config: ConfigService,
  ) {}

  async getUserRecommendations(userId: string, limit = 8) {
    const cacheKey = `reco:user:${userId}`;
    const cached = await this.redis.getJson<{
      items: unknown[];
      method: string;
      fallback: boolean;
    }>(cacheKey);
    if (cached && cached.items.length > 0) {
      return { ...cached, items: cached.items.slice(0, limit), cached: true };
    }

    const [user, enrollments, watchEvents] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          interests: true,
          skills: { include: { skill: { select: { name: true } } } },
        },
      }),
      this.prisma.enrollment.findMany({
        where: { userId },
        select: { courseId: true },
      }),
      this.prisma.learningEvent.findMany({
        where: {
          userId,
          eventType: { in: [LearningEventType.WATCH, LearningEventType.COMPLETE] },
        },
        select: { courseId: true },
        distinct: ['courseId'],
      }),
    ]);

    const enrolledCourseIds = enrollments.map((e) => e.courseId);
    const watchedCourseIds = watchEvents.map((w) => w.courseId);
    const userSkills = user?.skills.map((s) => s.skill.name) ?? [];

    const recoResult = await this.callRecoService<{
      items: RecoUserItem[];
      method: string;
    }>('/recommend/user', {
      userId,
      interests: user?.interests ?? [],
      skills: userSkills,
      enrolledCourseIds,
      watchedCourseIds,
      limit: RECO_CACHE_FETCH_LIMIT,
    });

    if (recoResult && recoResult.items.length > 0) {
      const hydrated = await this.hydrateRankedCourses(recoResult.items);
      const payload = {
        items: hydrated,
        method: recoResult.method || 'hybrid',
        fallback: false,
      };
      await this.redis.setJson(cacheKey, payload, RECO_CACHE_TTL_SECONDS);
      return { ...payload, items: payload.items.slice(0, limit) };
    }

    const fallbackCourses = await this.prisma.course.findMany({
      where: {
        isPublished: true,
        archivedAt: null,
        ...(enrolledCourseIds.length > 0 ? { id: { notIn: enrolledCourseIds } } : {}),
      },
      orderBy: [{ avgRating: 'desc' }, { enrollmentCount: 'desc' }],
      take: limit,
      include: {
        instructor: { select: { id: true, name: true, headline: true } },
        tags: { include: { tag: true } },
        skills: { include: { skill: true } },
      },
    });

    return {
      items: fallbackCourses.map((c) => ({
        ...this.formatCourse(c),
        score: c.avgRating,
        reason: 'Popular with learners on Morrow',
      })),
      method: 'popular-fallback',
      fallback: true,
    };
  }

  async getSimilarRecommendations(courseId: string, limit = 6) {
    const targetCourse = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, category: true, isPublished: true, archivedAt: true },
    });
    if (!targetCourse || !targetCourse.isPublished || targetCourse.archivedAt !== null) {
      throw new NotFoundException('Course not found');
    }

    const cacheKey = `reco:similar:${courseId}`;
    const cached = await this.redis.getJson<{ items: unknown[]; fallback: boolean }>(cacheKey);
    if (cached && cached.items.length > 0) {
      return { ...cached, items: cached.items.slice(0, limit), cached: true };
    }

    const recoResult = await this.callRecoService<{ items: RecoSimilarItem[] }>(
      '/recommend/similar',
      { courseId, limit: RECO_CACHE_FETCH_LIMIT },
    );

    if (recoResult && recoResult.items.length > 0) {
      const hydrated = await this.hydrateRankedCourses(recoResult.items);
      const payload = { items: hydrated, fallback: false };
      await this.redis.setJson(cacheKey, payload, RECO_CACHE_TTL_SECONDS);
      return { ...payload, items: payload.items.slice(0, limit) };
    }

    const fallbackCourses = await this.prisma.course.findMany({
      where: {
        id: { not: courseId },
        category: targetCourse.category,
        isPublished: true,
        archivedAt: null,
      },
      orderBy: [{ avgRating: 'desc' }, { enrollmentCount: 'desc' }],
      take: limit,
      include: {
        instructor: { select: { id: true, name: true, headline: true } },
        tags: { include: { tag: true } },
        skills: { include: { skill: true } },
      },
    });

    return {
      items: fallbackCourses.map((c) => ({
        ...this.formatCourse(c),
        score: c.avgRating,
        reason: `More in ${targetCourse.category}`,
      })),
      fallback: true,
    };
  }

  async getSkillGapRecommendations(userId: string, targetSkillsRaw?: string, limit = 8) {
    const targetRoleOrSkills = targetSkillsRaw
      ? targetSkillsRaw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    const cacheKey = targetRoleOrSkills.length === 0 ? `reco:skillgap:${userId}` : null;
    if (cacheKey) {
      const cached = await this.redis.getJson<{ items: unknown[]; fallback: boolean }>(cacheKey);
      if (cached && cached.items.length > 0) {
        return { ...cached, items: cached.items.slice(0, limit), cached: true };
      }
    }

    const [userSkills, enrollments] = await Promise.all([
      this.prisma.userSkill.findMany({
        where: { userId },
        include: { skill: { select: { name: true } } },
      }),
      this.prisma.enrollment.findMany({
        where: { userId },
        select: { courseId: true },
      }),
    ]);

    const currentSkills = userSkills.map((s) => s.skill.name);
    const enrolledCourseIds = enrollments.map((e) => e.courseId);

    const recoResult = await this.callRecoService<{ items: RecoSkillGapItem[] }>(
      '/recommend/skillgap',
      {
        userId,
        currentSkills,
        targetRoleOrSkills,
        enrolledCourseIds,
        limit: cacheKey ? RECO_CACHE_FETCH_LIMIT : limit,
      },
    );

    if (recoResult && recoResult.items.length > 0) {
      const hydrated = await this.hydrateRankedCourses(recoResult.items);
      const payload = { items: hydrated, fallback: false };
      if (cacheKey) {
        await this.redis.setJson(cacheKey, payload, RECO_CACHE_TTL_SECONDS);
      }
      return { ...payload, items: payload.items.slice(0, limit) };
    }

    const currentSet = new Set(currentSkills.map((s) => s.toLowerCase()));
    const targetSet = new Set(targetRoleOrSkills.map((s) => s.toLowerCase()));

    if (targetSet.size > 0) {
      const targetCandidates = await this.prisma.course.findMany({
        where: {
          isPublished: true,
          archivedAt: null,
          ...(enrolledCourseIds.length > 0 ? { id: { notIn: enrolledCourseIds } } : {}),
          skills: {
            some: {
              skill: {
                name: { in: targetRoleOrSkills, mode: 'insensitive' },
              },
            },
          },
        },
        orderBy: [{ avgRating: 'desc' }, { enrollmentCount: 'desc' }],
        include: {
          instructor: { select: { id: true, name: true, headline: true } },
          tags: { include: { tag: true } },
          skills: { include: { skill: true } },
        },
      });

      const matchedItems = targetCandidates
        .map((c) => {
          const targetMissingSkills = c.skills
            .map((s) => s.skill.name)
            .filter(
              (name) =>
                !currentSet.has(name.toLowerCase()) && targetSet.has(name.toLowerCase()),
            );
          return {
            course: c,
            missingSkills: targetMissingSkills,
          };
        })
        .filter((entry) => entry.missingSkills.length > 0)
        .sort((a, b) => {
          if (b.missingSkills.length !== a.missingSkills.length) {
            return b.missingSkills.length - a.missingSkills.length;
          }
          if (b.course.avgRating !== a.course.avgRating) {
            return b.course.avgRating - a.course.avgRating;
          }
          return b.course.enrollmentCount - a.course.enrollmentCount;
        })
        .slice(0, limit)
        .map(({ course, missingSkills }) => ({
          ...this.formatCourse(course),
          missingSkills,
          score: missingSkills.length,
          reason: `Builds target ${missingSkills.length > 1 ? 'skills' : 'skill'}: ${missingSkills
            .slice(0, 2)
            .join(', ')}`,
        }));

      return {
        items: matchedItems,
        fallback: true,
      };
    }

    const candidates = await this.prisma.course.findMany({
      where: {
        isPublished: true,
        archivedAt: null,
        ...(enrolledCourseIds.length > 0 ? { id: { notIn: enrolledCourseIds } } : {}),
      },
      orderBy: [{ avgRating: 'desc' }, { enrollmentCount: 'desc' }],
      take: limit,
      include: {
        instructor: { select: { id: true, name: true, headline: true } },
        tags: { include: { tag: true } },
        skills: { include: { skill: true } },
      },
    });

    return {
      items: candidates.map((c) => {
        const missingSkills = c.skills
          .map((s) => s.skill.name)
          .filter((name) => !currentSet.has(name.toLowerCase()));
        return {
          ...this.formatCourse(c),
          missingSkills,
          score: missingSkills.length,
          reason:
            missingSkills.length > 0
              ? `Helps you build: ${missingSkills.slice(0, 2).join(', ')}`
              : 'Expand your capabilities',
        };
      }),
      fallback: true,
    };
  }

  private async callRecoService<T>(path: string, body: unknown): Promise<T | null> {
    const recoUrl = this.config.get<string>('RECO_SERVICE_URL') || 'http://localhost:8000';
    const internalKey =
      this.config.get<string>('RECO_INTERNAL_KEY') ||
      'dev_only_internal_service_key_not_for_production';
    const timeoutMs = Number(this.config.get<string>('RECO_TIMEOUT_MS') || '600');

    try {
      const res = await fetch(`${recoUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Service-Key': internalKey,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        this.logger.warn(`Reco service ${path} returned HTTP ${res.status}`);
        return null;
      }
      return (await res.json()) as T;
    } catch (err) {
      this.logger.warn(`Reco service ${path} unavailable: ${(err as Error).message}`);
      return null;
    }
  }

  private async hydrateRankedCourses<T extends { courseId: string }>(ranked: T[]) {
    const ids = ranked.map((r) => r.courseId);
    const courses = await this.prisma.course.findMany({
      where: {
        id: { in: ids },
        isPublished: true,
        archivedAt: null,
      },
      include: {
        instructor: { select: { id: true, name: true, headline: true } },
        tags: { include: { tag: true } },
        skills: { include: { skill: true } },
      },
    });

    const byId = new Map(courses.map((c) => [c.id, this.formatCourse(c)]));
    return ranked
      .filter((r) => byId.has(r.courseId))
      .map((r) => ({
        ...r,
        ...byId.get(r.courseId)!,
      }));
  }

  private formatCourse(course: {
    id: string;
    slug: string;
    title: string;
    description: string;
    category: string;
    level: string;
    durationMinutes: number;
    coverColor: string | null;
    coverImage: string | null;
    icon: string | null;
    avgRating: number;
    ratingCount: number;
    enrollmentCount: number;
    instructor: { id: string; name: string; headline: string | null };
    tags: Array<{ tag: { name: string } }>;
    skills: Array<{ skill: { name: string } }>;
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
      avgRating: course.avgRating,
      ratingCount: course.ratingCount,
      enrollmentCount: course.enrollmentCount,
      instructor: course.instructor,
      tags: course.tags.map((t) => t.tag.name),
      skills: course.skills.map((s) => s.skill.name),
    };
  }
}
