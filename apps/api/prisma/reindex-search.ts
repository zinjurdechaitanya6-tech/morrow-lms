import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { MeiliSearch } from 'meilisearch';

const prisma = new PrismaClient();

async function main() {
  const host = process.env.MEILI_HOST || 'http://localhost:7700';
  const apiKey = process.env.MEILI_MASTER_KEY || 'change_me_master_key';
  const meili = new MeiliSearch({ host, apiKey });

  await meili.createIndex('courses', { primaryKey: 'id' }).catch(() => undefined);
  const index = meili.index('courses');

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

  const activeCourses = await prisma.course.findMany({
    where: {
      isPublished: true,
      archivedAt: null,
    },
    include: {
      instructor: { select: { name: true } },
      tags: { include: { tag: true } },
      skills: { include: { skill: true } },
    },
  });

  const documents = activeCourses.map((course) => ({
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
  }));

  await index.deleteAllDocuments();
  if (documents.length > 0) {
    await index.addDocuments(documents);
  }

  console.log(`Meilisearch reindex complete: ${documents.length} active published courses indexed.`);
}

main()
  .catch((error) => {
    console.error('Meilisearch reindex failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
