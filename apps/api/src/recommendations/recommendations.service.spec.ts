import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { RecommendationsService } from './recommendations.service';

interface MockCourseRow {
  id: string;
  title: string;
  slug: string;
  description: string;
  shortDescription: string | null;
  category: string;
  level: string;
  thumbnailUrl: string | null;
  avgRating: number;
  enrollmentCount: number;
  priceCents: number;
  totalDurationSec: number;
  totalLessons: number;
  instructor: { id: string; name: string; headline: string | null };
  tags: Array<{ tag: { name: string } }>;
  skills: Array<{ skill: { name: string } }>;
}

interface SkillGapItem {
  id: string;
  missingSkills: string[];
  reason: string;
  score: number;
}

function makeCourse(
  id: string,
  skills: string[],
  overrides: Partial<MockCourseRow> = {},
): MockCourseRow {
  return {
    id,
    title: `Course ${id}`,
    slug: `course-${id}`,
    description: `Full description for ${id}`,
    shortDescription: `Description for ${id}`,
    category: 'Data Science',
    level: 'Intermediate',
    thumbnailUrl: null,
    avgRating: 4.5,
    enrollmentCount: 100,
    priceCents: 0,
    totalDurationSec: 3600,
    totalLessons: 5,
    instructor: { id: 'inst-1', name: 'Instructor A', headline: null },
    tags: [],
    skills: skills.map((name) => ({ skill: { name } })),
    ...overrides,
  };
}

function createService(options: {
  userSkills?: string[];
  enrolledCourseIds?: string[];
  courses?: MockCourseRow[];
  recoResult?: unknown;
}) {
  const capturedCourseFindManyCalls: Array<Record<string, unknown>> = [];

  const prisma = {
    userSkill: {
      findMany: async () =>
        (options.userSkills ?? []).map((name) => ({ skill: { name } })),
    },
    enrollment: {
      findMany: async () =>
        (options.enrolledCourseIds ?? []).map((courseId) => ({ courseId })),
    },
    course: {
      findMany: async (args: Record<string, unknown>) => {
        capturedCourseFindManyCalls.push(args);
        return options.courses ?? [];
      },
    },
  };

  const redis = {
    getJson: async () => null,
    setJson: async () => undefined,
  };

  const config = {
    get: () => undefined,
  };

  const service = new RecommendationsService(
    prisma as never,
    redis as never,
    config as never,
  );

  (
    service as unknown as {
      callRecoService: () => Promise<unknown>;
    }
  ).callRecoService = async () => options.recoResult ?? null;

  return { service, capturedCourseFindManyCalls };
}

test('target-aware fallback filters target skills, excludes acquired/non-target skills, and formats reason', async () => {
  const { service, capturedCourseFindManyCalls } = createService({
    userSkills: ['Python'],
    enrolledCourseIds: ['c-enrolled'],
    recoResult: null,
    courses: [
      makeCourse('c-one', ['Python', 'SQL', 'Excel'], { avgRating: 4.9 }),
      makeCourse('c-two', ['SQL', 'Docker', 'Kubernetes'], { avgRating: 4.4 }),
      makeCourse('c-acquired-only', ['Python', 'Excel'], { avgRating: 5.0 }),
    ],
  });

  const result = (await service.getSkillGapRecommendations(
    'user-1',
    'Python, SQL, Docker',
    8,
  )) as { items: SkillGapItem[]; fallback: boolean };

  assert.equal(capturedCourseFindManyCalls.length, 1);
  const where = capturedCourseFindManyCalls[0].where as Record<string, unknown>;
  assert.equal(where.isPublished, true);
  assert.equal(where.archivedAt, null);
  assert.deepEqual(where.id, { notIn: ['c-enrolled'] });
  assert.deepEqual(where.skills, {
    some: {
      skill: {
        name: { in: ['Python', 'SQL', 'Docker'], mode: 'insensitive' },
      },
    },
  });

  assert.equal(result.fallback, true);
  assert.equal(result.items.length, 2);

  // c-two covers 2 missing target skills (SQL, Docker), so it ranks before c-one (1: SQL).
  assert.equal(result.items[0].id, 'c-two');
  assert.deepEqual(result.items[0].missingSkills, ['SQL', 'Docker']);
  assert.equal(result.items[0].reason, 'Builds target skills: SQL, Docker');

  assert.equal(result.items[1].id, 'c-one');
  assert.deepEqual(result.items[1].missingSkills, ['SQL']);
  assert.equal(result.items[1].reason, 'Builds target skill: SQL');
});

test('target-aware fallback triggers when FastAPI returns empty items and respects course exclusions', async () => {
  const { service, capturedCourseFindManyCalls } = createService({
    userSkills: [],
    enrolledCourseIds: ['enrolled-1', 'enrolled-2'],
    recoResult: { items: [] },
    courses: [makeCourse('c-match', ['SQL'])],
  });

  const result = (await service.getSkillGapRecommendations(
    'user-2',
    'sql',
    5,
  )) as { items: SkillGapItem[]; fallback: boolean };

  const where = capturedCourseFindManyCalls[0].where as Record<string, unknown>;
  assert.equal(where.isPublished, true);
  assert.equal(where.archivedAt, null);
  assert.deepEqual(where.id, { notIn: ['enrolled-1', 'enrolled-2'] });

  assert.equal(result.fallback, true);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].id, 'c-match');
  assert.deepEqual(result.items[0].missingSkills, ['SQL']);
  assert.equal(result.items[0].reason, 'Builds target skill: SQL');
});

test('no-target fallback preserves existing behavior without target skill filtering', async () => {
  const { service, capturedCourseFindManyCalls } = createService({
    userSkills: ['Python'],
    enrolledCourseIds: ['c-enrolled'],
    recoResult: null,
    courses: [
      makeCourse('c-alpha', ['Python', 'SQL', 'Docker']),
      makeCourse('c-beta', ['Python']),
    ],
  });

  const result = (await service.getSkillGapRecommendations(
    'user-3',
    undefined,
    8,
  )) as { items: SkillGapItem[]; fallback: boolean };

  const where = capturedCourseFindManyCalls[0].where as Record<string, unknown>;
  assert.equal(where.isPublished, true);
  assert.equal(where.archivedAt, null);
  assert.deepEqual(where.id, { notIn: ['c-enrolled'] });
  assert.equal(where.skills, undefined);

  assert.equal(result.fallback, true);
  assert.equal(result.items.length, 2);
  assert.deepEqual(result.items[0].missingSkills, ['SQL', 'Docker']);
  assert.equal(result.items[0].reason, 'Helps you build: SQL, Docker');
  assert.deepEqual(result.items[1].missingSkills, []);
  assert.equal(result.items[1].reason, 'Expand your capabilities');
});
