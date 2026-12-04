import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { MeiliSearch } from 'meilisearch';
import { PrismaService } from '../prisma/prisma.service';
import { SearchCoursesQueryDto } from './dto/search.dto';

@Injectable()
export class SearchService implements OnModuleInit {
  private readonly logger = new Logger(SearchService.name);
  private readonly meili: MeiliSearch;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    this.meili = new MeiliSearch({
      host: this.config.get<string>('MEILI_HOST') || 'http://localhost:7700',
      apiKey: this.config.get<string>('MEILI_MASTER_KEY') || 'change_me_master_key',
    });
  }

  async onModuleInit(): Promise<void> {
    try {
      const index = this.meili.index('courses');
      await index.updateSettings({
        searchableAttributes: [
          'title',
          'description',
          'category',
          'tags',
          'skills',
          'instructorName',
        ],
        filterableAttributes: [
          'category',
          'level',
          'skills',
          'tags',
          'avgRating',
          'isPublished',
        ],
        sortableAttributes: ['avgRating', 'enrollmentCount', 'durationMinutes', 'createdAt'],
      });
    } catch (err) {
      this.logger.warn(`Meilisearch index init skipped: ${(err as Error).message}`);
    }
  }

  async search(query: SearchCoursesQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 12;
    const filters: string[] = ['isPublished = true'];

    if (query.category) {
      filters.push(`category = "${this.escapeFilter(query.category)}"`);
    }
    if (query.level) {
      filters.push(`level = "${query.level}"`);
    }
    if (query.minRating !== undefined) {
      filters.push(`avgRating >= ${query.minRating}`);
    }
    const skillList = this.parseCommaList(query.skills);
    if (skillList.length > 0) {
      const skillFilters = skillList.map((s) => `skills = "${this.escapeFilter(s)}"`);
      filters.push(`(${skillFilters.join(' OR ')})`);
    }
    const tagList = this.parseCommaList(query.tags);
    if (tagList.length > 0) {
      const tagFilters = tagList.map((t) => `tags = "${this.escapeFilter(t)}"`);
      filters.push(`(${tagFilters.join(' OR ')})`);
    }

    const sortMap: Record<string, string[]> = {
      relevance: [],
      rating: ['avgRating:desc'],
      popular: ['enrollmentCount:desc'],
      newest: ['createdAt:desc'],
    };

    try {
      const index = this.meili.index('courses');
      const result = await index.search(query.q || '', {
        filter: filters.join(' AND '),
        sort: sortMap[query.sort ?? 'relevance'],
        facets: ['category', 'level', 'skills', 'tags'],
        limit,
        offset: (page - 1) * limit,
      });

      return {
        hits: result.hits,
        totalHits: result.estimatedTotalHits ?? result.hits.length,
        facets: result.facetDistribution ?? { category: {}, level: {}, skills: {}, tags: {} },
        processingTimeMs: result.processingTimeMs,
        page,
        limit,
      };
    } catch (err) {
      this.logger.warn(`Meilisearch query failed; falling back to PostgreSQL: ${(err as Error).message}`);
      return this.fallbackSearch(query, page, limit);
    }
  }

  private async fallbackSearch(query: SearchCoursesQueryDto, page: number, limit: number) {
    const start = Date.now();
    const skillList = this.parseCommaList(query.skills);
    const tagList = this.parseCommaList(query.tags);

    const where: Prisma.CourseWhereInput = {
      isPublished: true,
      archivedAt: null,
      ...(query.category ? { category: { equals: query.category, mode: 'insensitive' } } : {}),
      ...(query.level ? { level: query.level } : {}),
      ...(query.minRating !== undefined ? { avgRating: { gte: query.minRating } } : {}),
      ...(query.q
        ? {
            OR: [
              { title: { contains: query.q, mode: 'insensitive' } },
              { description: { contains: query.q, mode: 'insensitive' } },
              { category: { contains: query.q, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(skillList.length > 0
        ? {
            skills: {
              some: {
                skill: {
                  name: { in: skillList, mode: 'insensitive' },
                },
              },
            },
          }
        : {}),
      ...(tagList.length > 0
        ? {
            tags: {
              some: {
                tag: {
                  name: { in: tagList, mode: 'insensitive' },
                },
              },
            },
          }
        : {}),
    };

    const orderBy: Prisma.CourseOrderByWithRelationInput[] =
      query.sort === 'rating'
        ? [{ avgRating: 'desc' }]
        : query.sort === 'newest'
          ? [{ createdAt: 'desc' }]
          : [{ enrollmentCount: 'desc' }];

    const [courses, totalHits] = await this.prisma.$transaction([
      this.prisma.course.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy,
        include: {
          instructor: { select: { name: true } },
          tags: { include: { tag: true } },
          skills: { include: { skill: true } },
        },
      }),
      this.prisma.course.count({ where }),
    ]);

    return {
      hits: courses.map((c) => ({
        id: c.id,
        slug: c.slug,
        title: c.title,
        description: c.description,
        category: c.category,
        level: c.level,
        durationMinutes: c.durationMinutes,
        coverColor: c.coverColor,
        coverImage: c.coverImage,
        icon: c.icon,
        avgRating: c.avgRating,
        ratingCount: c.ratingCount,
        enrollmentCount: c.enrollmentCount,
        instructorName: c.instructor.name,
        tags: c.tags.map((t) => t.tag.name),
        skills: c.skills.map((s) => s.skill.name),
      })),
      totalHits,
      facets: { category: {}, level: {}, skills: {}, tags: {} },
      processingTimeMs: Date.now() - start,
      page,
      limit,
      fallback: true,
    };
  }

  private parseCommaList(raw?: string): string[] {
    if (!raw) return [];
    return raw
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }

  private escapeFilter(value: string): string {
    return value.replace(/"/g, '\\"');
  }
}
