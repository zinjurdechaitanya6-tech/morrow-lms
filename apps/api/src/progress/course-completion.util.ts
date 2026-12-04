import { randomBytes } from 'crypto';
import { EnrollmentStatus, Prisma, SkillSource } from '@prisma/client';

export function computeRequiredVideoSeconds(durationSeconds: number): number {
  return durationSeconds > 0 ? Math.ceil(durationSeconds * 0.9) : 0;
}

export async function evaluateAndFinalizeCourseCompletion(
  tx: Prisma.TransactionClient,
  params: {
    userId: string;
    courseId: string;
    enrollmentId: string;
    currentStatus: EnrollmentStatus;
  },
) {
  const { userId, courseId, enrollmentId, currentStatus } = params;

  const [courseLessons, completedProgress] = await Promise.all([
    tx.lesson.findMany({
      where: { module: { courseId } },
      select: {
        id: true,
        quiz: { select: { id: true } },
      },
    }),
    tx.lessonProgress.findMany({
      where: { enrollmentId, completed: true },
      select: { lessonId: true },
    }),
  ]);

  const completedLessonIds = new Set(completedProgress.map((p) => p.lessonId));
  const quizIds = courseLessons
    .map((l) => l.quiz?.id)
    .filter((id): id is string => Boolean(id));

  const passedQuizIds = new Set<string>();
  if (quizIds.length > 0) {
    const passedAttempts = await tx.quizAttempt.findMany({
      where: {
        userId,
        quizId: { in: quizIds },
        passed: true,
      },
      select: { quizId: true },
    });
    for (const attempt of passedAttempts) {
      passedQuizIds.add(attempt.quizId);
    }
  }

  const allLessonsSatisfied =
    courseLessons.length > 0 &&
    courseLessons.every(
      (l) => completedLessonIds.has(l.id) && (!l.quiz || passedQuizIds.has(l.quiz.id)),
    );

  let certificate = null;
  if (allLessonsSatisfied) {
    if (currentStatus !== EnrollmentStatus.COMPLETED) {
      await tx.enrollment.update({
        where: { id: enrollmentId },
        data: { status: EnrollmentStatus.COMPLETED, completedAt: new Date() },
      });

      const courseSkills = await tx.courseSkill.findMany({
        where: { courseId },
        select: { skillId: true },
      });
      for (const cs of courseSkills) {
        await tx.userSkill.upsert({
          where: { userId_skillId: { userId, skillId: cs.skillId } },
          update: {},
          create: {
            userId,
            skillId: cs.skillId,
            source: SkillSource.COURSE,
          },
        });
      }
    }

    const existingCert = await tx.certificate.findUnique({
      where: { userId_courseId: { userId, courseId } },
    });
    if (existingCert) {
      certificate = existingCert;
    } else {
      const serialNumber = `MORROW-${Date.now().toString(36).toUpperCase()}-${randomBytes(3)
        .toString('hex')
        .toUpperCase()}`;
      certificate = await tx.certificate.create({
        data: {
          userId,
          courseId,
          serialNumber,
        },
      });
    }
  }

  return {
    completedLessons: completedLessonIds.size,
    totalLessons: courseLessons.length,
    courseCompleted: allLessonsSatisfied,
    certificate,
  };
}
