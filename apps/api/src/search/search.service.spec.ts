import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { SearchCoursesQueryDto } from './dto/search.dto';
import { SearchService } from './search.service';

function createConfig(): ConfigService {
  return {
    get: (key: string) => {
      if (key === 'MEILI_HOST') return 'http://localhost:7700';
      if (key === 'MEILI_MASTER_KEY') return 'test_key';
      return undefined;
    },
  } as unknown as ConfigService;
}

void test('SearchCoursesQueryDto validates tags as optional string', async () => {
  const validDto = plainToInstance(SearchCoursesQueryDto, { tags: 'design, storytelling' });
  const validErrors = await validate(validDto);
  assert.equal(validErrors.length, 0);

  const invalidDto = plainToInstance(SearchCoursesQueryDto, { tags: 12345 });
  const invalidErrors = await validate(invalidDto);
  assert.equal(invalidErrors.length > 0, true);
});

void test('SearchService.search applies tags filter to Meilisearch query', async () => {
  const prisma = {} as PrismaService;
  const service = new SearchService(createConfig(), prisma);

  let capturedFilter: string | undefined;
  let capturedFacets: string[] | undefined;

  (service as unknown as { meili: unknown }).meili = {
    index: () => ({
      search: async (_q: string, opts: { filter: string; facets: string[] }) => {
        capturedFilter = opts.filter;
        capturedFacets = opts.facets;
        return {
          hits: [{ id: 'c1', title: 'The art of visual storytelling', tags: ['design', 'storytelling'] }],
          estimatedTotalHits: 1,
          facetDistribution: { category: {}, level: {}, skills: {}, tags: { design: 1 } },
          processingTimeMs: 2,
        };
      },
    }),
  };

  const result = await service.search({ tags: 'design, ai', page: 1, limit: 12 });
  assert.equal(capturedFilter, 'isPublished = true AND (tags = "design" OR tags = "ai")');
  assert.deepEqual(capturedFacets, ['category', 'level', 'skills', 'tags']);
  assert.equal(result.totalHits, 1);
});

void test('SearchService.search falls back to PostgreSQL with tags and excludes archived/unpublished', async () => {
  let capturedWhere: Record<string, unknown> | undefined;

  const prisma = {
    $transaction: async (queries: Array<Promise<unknown>>) => Promise.all(queries),
    course: {
      findMany: async (args: { where: Record<string, unknown> }) => {
        capturedWhere = args.where;
        return [];
      },
      count: async () => 0,
    },
  } as unknown as PrismaService;

  const service = new SearchService(createConfig(), prisma);
  (service as unknown as { meili: unknown }).meili = {
    index: () => ({
      search: async () => {
        throw new Error('Meilisearch unreachable');
      },
    }),
  };

  const result = (await service.search({ tags: 'storytelling, ai', page: 1, limit: 12 })) as {
    fallback?: boolean;
    totalHits: number;
  };

  assert.equal(result.fallback, true);
  assert.equal(result.totalHits, 0);
  assert.equal(capturedWhere?.isPublished, true);
  assert.equal(capturedWhere?.archivedAt, null);
  assert.deepEqual(capturedWhere?.tags, {
    some: {
      tag: {
        name: { in: ['storytelling', 'ai'], mode: 'insensitive' },
      },
    },
  });
});
