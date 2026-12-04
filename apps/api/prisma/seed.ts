import { randomBytes, scryptSync } from 'crypto';
import {
  CourseLevel,
  EnrollmentStatus,
  LearningEventType,
  LessonType,
  PrismaClient,
  Role,
  SkillSource,
} from '@prisma/client';

const prisma = new PrismaClient();

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const seedCourses = [
  {
    id: 'c1',
    title: 'The art of visual storytelling',
    category: 'Design',
    level: CourseLevel.BEGINNER,
    durationMinutes: 260,
    coverColor: '#dce8d9',
    coverImage: 'photo-1558655146-9f40138edfeb',
    icon: '✳',
    instructorEmail: 'mina@morrow.local',
    avgRating: 4.9,
    ratingCount: 1,
    enrollmentCount: 2400,
    tags: ['design', 'storytelling', 'creative', 'visual'],
    skills: ['visual hierarchy', 'storytelling', 'composition'],
    description:
      'Learn to shape ideas into clear, memorable visual stories. Build confidence with composition, type, and color.',
  },
  {
    id: 'c2',
    title: 'Product thinking for everyone',
    category: 'Product',
    level: CourseLevel.ALL_LEVELS,
    durationMinutes: 190,
    coverColor: '#f3e6d2',
    coverImage: 'photo-1552664730-d307ca884978',
    icon: '◉',
    instructorEmail: 'jordan@morrow.local',
    avgRating: 4.8,
    ratingCount: 1,
    enrollmentCount: 1800,
    tags: ['product', 'strategy', 'leadership', 'business'],
    skills: ['product strategy', 'user research', 'prioritization'],
    description:
      'A practical framework for building products people actually need, from first insight to confident launch.',
  },
  {
    id: 'c3',
    title: 'Data, made understandable',
    category: 'Data',
    level: CourseLevel.INTERMEDIATE,
    durationMinutes: 305,
    coverColor: '#e4def2',
    coverImage: 'photo-1551288049-bebda4e38f71',
    icon: '⌁',
    instructorEmail: 'sofia@morrow.local',
    avgRating: 4.9,
    ratingCount: 1,
    enrollmentCount: 3100,
    tags: ['data', 'analytics', 'visualization', 'business'],
    skills: ['data analysis', 'data storytelling', 'dashboards'],
    description:
      'Turn messy data into useful decisions. Get hands-on with analysis, dashboards, and the stories behind the numbers.',
  },
  {
    id: 'c4',
    title: 'Write with clarity & confidence',
    category: 'Writing',
    level: CourseLevel.BEGINNER,
    durationMinutes: 165,
    coverColor: '#f4dcd5',
    coverImage: 'photo-1455390582262-044cdead277a',
    icon: '✎',
    instructorEmail: 'theo@morrow.local',
    avgRating: 4.7,
    ratingCount: 1,
    enrollmentCount: 986,
    tags: ['writing', 'communication', 'creative'],
    skills: ['clear writing', 'editing', 'communication'],
    description:
      'Make every sentence earn its place. Find your voice, edit with intention, and write for the people reading.',
  },
  {
    id: 'c5',
    title: 'Build your first AI workflow',
    category: 'Technology',
    level: CourseLevel.ALL_LEVELS,
    durationMinutes: 210,
    coverColor: '#d8e9eb',
    coverImage: 'photo-1677442136019-21780ecad995',
    icon: '⌘',
    instructorEmail: 'amara@morrow.local',
    avgRating: 4.8,
    ratingCount: 1,
    enrollmentCount: 4200,
    tags: ['technology', 'ai', 'automation', 'productivity'],
    skills: ['AI fluency', 'workflow design', 'automation'],
    description:
      'Put AI to work on the tasks that matter. Design useful prompts and workflows that save time without losing your judgment.',
  },
  {
    id: 'c6',
    title: 'Design systems, from scratch',
    category: 'Design',
    level: CourseLevel.INTERMEDIATE,
    durationMinutes: 375,
    coverColor: '#e9e5d9',
    coverImage: 'photo-1559028006-448665bd7c7f',
    icon: '▦',
    instructorEmail: 'mina@morrow.local',
    avgRating: 4.9,
    ratingCount: 1,
    enrollmentCount: 1200,
    tags: ['design', 'product', 'systems', 'creative'],
    skills: ['design systems', 'components', 'accessibility'],
    description:
      'Create a design system your team will love using. Learn foundations, tokens, components, and how to scale.',
  },
  {
    id: 'c7',
    title: 'Research that moves people',
    category: 'Product',
    level: CourseLevel.INTERMEDIATE,
    durationMinutes: 240,
    coverColor: '#e8e2d9',
    coverImage: 'photo-1521737711867-e3b97375f902',
    icon: '⌕',
    instructorEmail: 'alex@morrow.local',
    avgRating: 4.8,
    ratingCount: 1,
    enrollmentCount: 1100,
    tags: ['research', 'product', 'design', 'strategy'],
    skills: ['user research', 'interviewing', 'synthesis'],
    description:
      'Ask better questions, listen for what is unsaid, and turn research into a shared source of momentum.',
  },
  {
    id: 'c8',
    title: 'The thoughtful presentation',
    category: 'Writing',
    level: CourseLevel.BEGINNER,
    durationMinutes: 135,
    coverColor: '#e4e7d9',
    coverImage: 'photo-1475721027785-f74eccf877e2',
    icon: '▤',
    instructorEmail: 'theo@morrow.local',
    avgRating: 4.7,
    ratingCount: 1,
    enrollmentCount: 754,
    tags: ['communication', 'writing', 'leadership'],
    skills: ['presenting', 'communication', 'storytelling'],
    description:
      'From a blank page to a room full of nodding heads. Build presentations people can follow, feel, and remember.',
  },
];

const peerProfiles = [
  {
    id: 'demo',
    email: 'demo@morrow.local',
    name: 'Sam Taylor',
    interests: ['design', 'product', 'creative'],
    skills: ['visual hierarchy', 'composition', 'user research'],
    enrolled: ['c1'],
    watched: ['c1', 'c7'],
    wishlist: ['c6'],
  },
  {
    id: 'u1',
    email: 'u1@morrow.local',
    name: 'Maya Lin',
    interests: ['design', 'product', 'creative'],
    skills: ['visual hierarchy', 'composition', 'user research'],
    enrolled: ['c1'],
    watched: ['c1', 'c7'],
    wishlist: ['c2'],
  },
  {
    id: 'u2',
    email: 'u2@morrow.local',
    name: 'Liam Patel',
    interests: ['data', 'technology', 'business'],
    skills: ['data analysis', 'automation'],
    enrolled: ['c3', 'c5'],
    watched: ['c3'],
    wishlist: ['c2'],
  },
  {
    id: 'u3',
    email: 'u3@morrow.local',
    name: 'Clara Vance',
    interests: ['design', 'writing', 'communication'],
    skills: ['storytelling', 'clear writing'],
    enrolled: ['c4', 'c8'],
    watched: ['c1', 'c4'],
    wishlist: ['c1'],
  },
  {
    id: 'u4',
    email: 'u4@morrow.local',
    name: 'Noah Kim',
    interests: ['product', 'technology', 'strategy'],
    skills: ['prioritization', 'workflow design'],
    enrolled: ['c2', 'c5'],
    watched: ['c2', 'c7'],
    wishlist: ['c3'],
  },
  {
    id: 'u5',
    email: 'u5@morrow.local',
    name: 'Elena Costa',
    interests: ['design', 'data', 'product'],
    skills: ['dashboards', 'user research'],
    enrolled: ['c6', 'c3'],
    watched: ['c6', 'c3'],
    wishlist: ['c7'],
  },
];

async function main() {
  const defaultPassword = process.env.SEED_DEFAULT_PASSWORD || 'morrow-dev-seed-password';
  const sharedHash = hashPassword(defaultPassword);

  // 1. Seed Admin
  await prisma.user.upsert({
    where: { email: 'admin@morrow.local' },
    update: {},
    create: {
      id: 'admin',
      email: 'admin@morrow.local',
      passwordHash: sharedHash,
      name: 'Morrow Admin',
      role: Role.ADMIN,
      headline: 'Platform Administrator',
    },
  });

  // 2. Seed Instructors
  const instructors = [
    { id: 'inst-mina', email: 'mina@morrow.local', name: 'Mina Park', headline: 'Design Lead at Figma' },
    { id: 'inst-jordan', email: 'jordan@morrow.local', name: 'Jordan Lee', headline: 'Director of Product at Linear' },
    { id: 'inst-sofia', email: 'sofia@morrow.local', name: 'Sofia Ramirez', headline: 'Analytics at Notion' },
    { id: 'inst-theo', email: 'theo@morrow.local', name: 'Theo Brooks', headline: 'Editor & author' },
    { id: 'inst-amara', email: 'amara@morrow.local', name: 'Amara Okafor', headline: 'AI Educator' },
    { id: 'inst-alex', email: 'alex@morrow.local', name: 'Alex Chen', headline: 'Researcher at Airbnb' },
  ];

  const instructorByEmail = new Map<string, string>();
  for (const inst of instructors) {
    const user = await prisma.user.upsert({
      where: { email: inst.email },
      update: { name: inst.name, headline: inst.headline },
      create: {
        id: inst.id,
        email: inst.email,
        passwordHash: sharedHash,
        name: inst.name,
        role: Role.INSTRUCTOR,
        headline: inst.headline,
      },
    });
    instructorByEmail.set(inst.email, user.id);
  }

  // 3. Seed Tags & Skills
  const allTags = new Set<string>();
  const allSkills = new Set<string>();
  for (const c of seedCourses) {
    c.tags.forEach((t) => allTags.add(t));
    c.skills.forEach((s) => allSkills.add(s));
  }
  for (const p of peerProfiles) {
    p.skills.forEach((s) => allSkills.add(s));
  }

  const tagMap = new Map<string, string>();
  for (const name of allTags) {
    const slug = slugify(name);
    const tag = await prisma.tag.upsert({
      where: { slug },
      update: {},
      create: { slug, name },
    });
    tagMap.set(name, tag.id);
  }

  const skillMap = new Map<string, string>();
  for (const name of allSkills) {
    const slug = slugify(name);
    const skill = await prisma.skill.upsert({
      where: { slug },
      update: {},
      create: { slug, name },
    });
    skillMap.set(name, skill.id);
  }

  // 4. Seed Courses, Modules, Lessons, and Sample Quiz
  for (const c of seedCourses) {
    const instructorId = instructorByEmail.get(c.instructorEmail)!;
    const course = await prisma.course.upsert({
      where: { id: c.id },
      update: {
        title: c.title,
        description: c.description,
        category: c.category,
        level: c.level,
        durationMinutes: c.durationMinutes,
        coverColor: c.coverColor,
        coverImage: c.coverImage,
        icon: c.icon,
        isPublished: true,
        archivedAt: null,
        avgRating: c.avgRating,
        ratingCount: c.ratingCount,
        enrollmentCount: c.enrollmentCount,
      },
      create: {
        id: c.id,
        slug: slugify(c.title),
        title: c.title,
        description: c.description,
        category: c.category,
        level: c.level,
        durationMinutes: c.durationMinutes,
        coverColor: c.coverColor,
        coverImage: c.coverImage,
        icon: c.icon,
        isPublished: true,
        archivedAt: null,
        avgRating: c.avgRating,
        ratingCount: c.ratingCount,
        enrollmentCount: c.enrollmentCount,
        instructorId,
      },
    });

    for (const tagName of c.tags) {
      const tagId = tagMap.get(tagName)!;
      await prisma.courseTag.upsert({
        where: { courseId_tagId: { courseId: course.id, tagId } },
        update: {},
        create: { courseId: course.id, tagId },
      });
    }

    for (const skillName of c.skills) {
      const skillId = skillMap.get(skillName)!;
      await prisma.courseSkill.upsert({
        where: { courseId_skillId: { courseId: course.id, skillId } },
        update: {},
        create: { courseId: course.id, skillId },
      });
    }

    const mod = await prisma.module.upsert({
      where: { courseId_order: { courseId: course.id, order: 1 } },
      update: {},
      create: {
        id: `${c.id}-m1`,
        courseId: course.id,
        title: 'Foundations',
        order: 1,
      },
    });

    const lesson1 = await prisma.lesson.upsert({
      where: { moduleId_order: { moduleId: mod.id, order: 1 } },
      update: {
        videoUrl: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4',
        durationSeconds: 5,
      },
      create: {
        id: `${c.id}-l1`,
        moduleId: mod.id,
        title: c.id === 'c1' ? 'Start with the story' : `Introduction to ${c.title}`,
        order: 1,
        type: LessonType.VIDEO,
        videoUrl: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4',
        durationSeconds: 5,
        isFreePreview: true,
      },
    });

    await prisma.lesson.upsert({
      where: { moduleId_order: { moduleId: mod.id, order: 2 } },
      update: {},
      create: {
        id: `${c.id}-l2`,
        moduleId: mod.id,
        title: 'Field notes & key takeaways',
        order: 2,
        type: LessonType.TEXT,
        contentMarkdown: `# ${c.title}\n\n${c.description}`,
        durationSeconds: 300,
      },
    });

    if (c.id === 'c1') {
      const quiz = await prisma.quiz.upsert({
        where: { lessonId: lesson1.id },
        update: {},
        create: {
          id: 'c1-l1-quiz',
          lessonId: lesson1.id,
          title: 'Quick Check: Visual Storytelling',
          passScore: 100,
        },
      });

      const question = await prisma.quizQuestion.upsert({
        where: { quizId_order: { quizId: quiz.id, order: 1 } },
        update: {},
        create: {
          id: 'c1-l1-q1',
          quizId: quiz.id,
          prompt: 'What should a strong visual story do first?',
          order: 1,
          skillId: skillMap.get('visual hierarchy'),
        },
      });

      await prisma.quizOption.upsert({
        where: { questionId_order: { questionId: question.id, order: 1 } },
        update: {},
        create: { id: 'c1-l1-q1-o1', questionId: question.id, text: 'Use as many colors as possible', order: 1 },
      });

      const correctOpt = await prisma.quizOption.upsert({
        where: { questionId_order: { questionId: question.id, order: 2 } },
        update: {},
        create: {
          id: 'c1-l1-q1-o2',
          questionId: question.id,
          text: 'Give the viewer a clear place to begin',
          order: 2,
        },
      });

      await prisma.quizOption.upsert({
        where: { questionId_order: { questionId: question.id, order: 3 } },
        update: {},
        create: { id: 'c1-l1-q1-o3', questionId: question.id, text: 'Explain every detail at once', order: 3 },
      });

      await prisma.quizQuestionAnswer.upsert({
        where: { questionId: question.id },
        update: { correctOptionId: correctOpt.id },
        create: { questionId: question.id, correctOptionId: correctOpt.id },
      });
    }
  }

  // 5. Seed Learner Profiles, Skills, Enrollments, Progress, Wishlists, Ratings & Events
  for (const p of peerProfiles) {
    const user = await prisma.user.upsert({
      where: { email: p.email },
      update: { name: p.name, interests: p.interests },
      create: {
        id: p.id,
        email: p.email,
        passwordHash: sharedHash,
        name: p.name,
        role: Role.STUDENT,
        headline: 'Curious learner',
        interests: p.interests,
      },
    });

    for (const skillName of p.skills) {
      const skillId = skillMap.get(skillName)!;
      await prisma.userSkill.upsert({
        where: { userId_skillId: { userId: user.id, skillId } },
        update: {},
        create: {
          userId: user.id,
          skillId,
          source: SkillSource.MANUAL,
        },
      });
    }

    for (const courseId of p.enrolled) {
      const enrollment = await prisma.enrollment.upsert({
        where: { userId_courseId: { userId: user.id, courseId } },
        update: {},
        create: {
          userId: user.id,
          courseId,
          status: EnrollmentStatus.ACTIVE,
        },
      });

      await prisma.lessonProgress.upsert({
        where: { enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId: `${courseId}-l1` } },
        update: {},
        create: {
          enrollmentId: enrollment.id,
          lessonId: `${courseId}-l1`,
          watchedSeconds: 260,
          completed: p.id !== 'demo',
          completedAt: p.id !== 'demo' ? new Date() : null,
        },
      });

      await prisma.rating.upsert({
        where: { userId_courseId: { userId: user.id, courseId } },
        update: {},
        create: {
          userId: user.id,
          courseId,
          score: 5,
          review: 'Clear, practical, and thoughtfully paced.',
        },
      });
    }

    for (const courseId of p.wishlist) {
      await prisma.wishlistItem.upsert({
        where: { userId_courseId: { userId: user.id, courseId } },
        update: {},
        create: { userId: user.id, courseId },
      });
    }

    // Seed baseline LearningEvents only if user has none yet
    const existingEvents = await prisma.learningEvent.count({ where: { userId: user.id } });
    if (existingEvents === 0) {
      for (const courseId of p.enrolled) {
        await prisma.learningEvent.create({
          data: {
            userId: user.id,
            courseId,
            eventType: LearningEventType.ENROLL,
          },
        });
      }
      for (const courseId of p.watched) {
        await prisma.learningEvent.create({
          data: {
            userId: user.id,
            courseId,
            lessonId: `${courseId}-l1`,
            eventType: LearningEventType.WATCH,
            metadata: { source: 'seed' },
          },
        });
      }
    }
  }

  console.log('Seed completed: 8 courses, 6 instructors, 6 learner profiles (demo + u1..u5), 1 admin.');
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
