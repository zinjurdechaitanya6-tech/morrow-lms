import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { LearningEventType, Role, SkillSource } from '@prisma/client';
import { AuthUser } from '../common/types/auth-user.type';
import { PrismaService } from '../prisma/prisma.service';
import { evaluateAndFinalizeCourseCompletion } from '../progress/course-completion.util';
import { RedisService } from '../redis/redis.service';
import { SyncQueueService } from '../workers/sync-queue.service';
import { CreateLessonDto, SubmitQuizDto, UpdateLessonDto } from './dto/lessons.dto';

@Injectable()
export class LessonsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly syncQueue: SyncQueueService,
  ) {}

  async listCourseLessons(courseId: string, viewer: AuthUser | null) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, isPublished: true, archivedAt: true, instructorId: true },
    });
    if (!course) {
      throw new NotFoundException('Course not found');
    }

    const isOwnerOrAdmin =
      viewer !== null && (viewer.role === Role.ADMIN || course.instructorId === viewer.id);

    let hasFullAccess = isOwnerOrAdmin;
    if (!hasFullAccess && viewer) {
      const enrollment = await this.prisma.enrollment.findUnique({
        where: { userId_courseId: { userId: viewer.id, courseId } },
        select: { id: true },
      });
      hasFullAccess = Boolean(enrollment);
    }

    const isArchivedAccessibleToEnrolled = course.archivedAt !== null && hasFullAccess;
    if (!isOwnerOrAdmin && !isArchivedAccessibleToEnrolled && (!course.isPublished || course.archivedAt !== null)) {
      throw new NotFoundException('Course not found');
    }

    const modules = await this.prisma.module.findMany({
      where: { courseId },
      orderBy: { order: 'asc' },
      include: {
        lessons: {
          orderBy: { order: 'asc' },
          include: {
            quiz: { select: { id: true, title: true, passScore: true } },
          },
        },
      },
    });

    return {
      courseId,
      hasFullAccess,
      modules: modules.map((m) => ({
        id: m.id,
        title: m.title,
        order: m.order,
        lessons: m.lessons.map((l) => {
          const canReadContent = hasFullAccess || l.isFreePreview;
          return {
            id: l.id,
            title: l.title,
            order: l.order,
            type: l.type,
            durationSeconds: l.durationSeconds,
            isFreePreview: l.isFreePreview,
            videoUrl: canReadContent ? l.videoUrl : null,
            contentMarkdown: canReadContent ? l.contentMarkdown : null,
            hasQuiz: Boolean(l.quiz),
          };
        }),
      })),
    };
  }

  async getLessonById(lessonId: string, viewer: AuthUser) {
    // Explicitly omit QuizQuestionAnswer so correctOptionId is never exposed to learners
    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId },
      include: {
        module: {
          include: {
            course: { select: { id: true, instructorId: true, isPublished: true, archivedAt: true } },
          },
        },
        quiz: {
          select: {
            id: true,
            title: true,
            passScore: true,
            questions: {
              orderBy: { order: 'asc' },
              select: {
                id: true,
                prompt: true,
                order: true,
                options: {
                  orderBy: { order: 'asc' },
                  select: {
                    id: true,
                    text: true,
                    order: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!lesson) {
      throw new NotFoundException('Lesson not found');
    }

    const course = lesson.module.course;
    const isOwnerOrAdmin = viewer.role === Role.ADMIN || course.instructorId === viewer.id;

    if (!isOwnerOrAdmin) {
      const enrollment = await this.prisma.enrollment.findUnique({
        where: { userId_courseId: { userId: viewer.id, courseId: course.id } },
        select: { id: true },
      });
      if (!enrollment) {
        if (!course.isPublished || course.archivedAt !== null) {
          throw new NotFoundException('Lesson not found');
        }
        throw new ForbiddenException('You must be enrolled in this course to access this lesson');
      }
      if (!course.isPublished && course.archivedAt === null) {
        throw new NotFoundException('Lesson not found');
      }
    }

    return {
      id: lesson.id,
      moduleId: lesson.moduleId,
      courseId: course.id,
      title: lesson.title,
      order: lesson.order,
      type: lesson.type,
      videoUrl: lesson.videoUrl,
      contentMarkdown: lesson.contentMarkdown,
      durationSeconds: lesson.durationSeconds,
      isFreePreview: lesson.isFreePreview,
      quiz: lesson.quiz,
    };
  }

  async createLesson(courseId: string, dto: CreateLessonDto, user: AuthUser) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, instructorId: true },
    });
    if (!course) {
      throw new NotFoundException('Course not found');
    }
    if (user.role !== Role.ADMIN && course.instructorId !== user.id) {
      throw new ForbiddenException('You can only add lessons to courses you own');
    }

    if (dto.quiz) {
      for (const q of dto.quiz.questions) {
        if (q.correctOptionIndex >= q.options.length) {
          throw new BadRequestException(
            `correctOptionIndex ${q.correctOptionIndex} is out of bounds for question "${q.prompt}"`,
          );
        }
      }
    }

    return this.prisma.$transaction(async (tx) => {
      let moduleId = dto.moduleId;
      if (moduleId) {
        const mod = await tx.module.findUnique({ where: { id: moduleId } });
        if (!mod || mod.courseId !== courseId) {
          throw new BadRequestException('moduleId does not belong to the target course');
        }
      } else {
        const existingMod = await tx.module.findFirst({
          where: { courseId },
          orderBy: { order: 'asc' },
        });
        if (existingMod) {
          moduleId = existingMod.id;
        } else {
          const createdMod = await tx.module.create({
            data: { courseId, title: 'Module 1', order: 1 },
          });
          moduleId = createdMod.id;
        }
      }

      const lesson = await tx.lesson.create({
        data: {
          moduleId,
          title: dto.title.trim(),
          order: dto.order,
          type: dto.type,
          videoUrl: dto.videoUrl,
          contentMarkdown: dto.contentMarkdown,
          durationSeconds: dto.durationSeconds ?? 0,
          isFreePreview: dto.isFreePreview ?? false,
        },
      });

      if (dto.quiz) {
        const quiz = await tx.quiz.create({
          data: {
            lessonId: lesson.id,
            title: dto.quiz.title,
            passScore: dto.quiz.passScore ?? 70,
          },
        });

        for (let qIdx = 0; qIdx < dto.quiz.questions.length; qIdx++) {
          const qDto = dto.quiz.questions[qIdx];
          let skillId: string | undefined;
          if (qDto.skillSlug) {
            const skill = await tx.skill.findUnique({ where: { slug: qDto.skillSlug } });
            if (!skill) {
              throw new BadRequestException(`Unknown skillSlug: ${qDto.skillSlug}`);
            }
            skillId = skill.id;
          }

          const question = await tx.quizQuestion.create({
            data: {
              quizId: quiz.id,
              prompt: qDto.prompt.trim(),
              order: qIdx + 1,
              skillId,
            },
          });

          const createdOptions = [];
          for (let oIdx = 0; oIdx < qDto.options.length; oIdx++) {
            const opt = await tx.quizOption.create({
              data: {
                questionId: question.id,
                text: qDto.options[oIdx],
                order: oIdx + 1,
              },
            });
            createdOptions.push(opt);
          }

          const correctOpt = createdOptions[qDto.correctOptionIndex];
          await tx.quizQuestionAnswer.create({
            data: {
              questionId: question.id,
              correctOptionId: correctOpt.id,
            },
          });
        }
      }

      return lesson;
    });
  }

  async updateLesson(lessonId: string, dto: UpdateLessonDto, user: AuthUser) {
    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId },
      include: { module: { include: { course: { select: { instructorId: true } } } } },
    });
    if (!lesson) {
      throw new NotFoundException('Lesson not found');
    }
    if (user.role !== Role.ADMIN && lesson.module.course.instructorId !== user.id) {
      throw new ForbiddenException('You can only update lessons in courses you own');
    }

    return this.prisma.lesson.update({
      where: { id: lessonId },
      data: {
        ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
        ...(dto.order !== undefined ? { order: dto.order } : {}),
        ...(dto.type !== undefined ? { type: dto.type } : {}),
        ...(dto.videoUrl !== undefined ? { videoUrl: dto.videoUrl } : {}),
        ...(dto.contentMarkdown !== undefined ? { contentMarkdown: dto.contentMarkdown } : {}),
        ...(dto.durationSeconds !== undefined ? { durationSeconds: dto.durationSeconds } : {}),
        ...(dto.isFreePreview !== undefined ? { isFreePreview: dto.isFreePreview } : {}),
      },
    });
  }

  async submitQuiz(lessonId: string, dto: SubmitQuizDto, user: AuthUser) {
    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId },
      include: {
        module: { select: { courseId: true } },
        quiz: {
          include: {
            questions: {
              include: {
                options: { select: { id: true } },
                answerKey: { select: { correctOptionId: true } },
                skill: { select: { id: true, name: true, slug: true } },
              },
            },
          },
        },
      },
    });

    if (!lesson || !lesson.quiz) {
      throw new NotFoundException('Quiz not found for this lesson');
    }

    const courseId = lesson.module.courseId;
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { userId_courseId: { userId: user.id, courseId } },
      select: { id: true, status: true },
    });
    if (!enrollment) {
      throw new ForbiddenException('You must be enrolled in this course to submit quizzes');
    }

    const quiz = lesson.quiz;
    const questionMap = new Map(quiz.questions.map((q) => [q.id, q]));
    const submittedByQuestion = new Map<string, string>();

    for (const ans of dto.answers) {
      if (submittedByQuestion.has(ans.questionId)) {
        throw new BadRequestException(`Duplicate answer for question ${ans.questionId}`);
      }
      const question = questionMap.get(ans.questionId);
      if (!question) {
        throw new BadRequestException(`Question ${ans.questionId} does not belong to this quiz`);
      }
      const validOption = question.options.some((o) => o.id === ans.optionId);
      if (!validOption) {
        throw new BadRequestException(
          `Option ${ans.optionId} does not belong to question ${ans.questionId}`,
        );
      }
      submittedByQuestion.set(ans.questionId, ans.optionId);
    }

    let correctCount = 0;
    const responseRows: Array<{
      questionId: string;
      selectedOptionId: string;
      isCorrect: boolean;
    }> = [];
    const skillsToAward: Array<{ id: string; name: string; slug: string }> = [];

    for (const q of quiz.questions) {
      const selectedOptionId = submittedByQuestion.get(q.id);
      if (!selectedOptionId) {
        throw new BadRequestException(`Missing answer for question ${q.id}`);
      }
      const isCorrect = q.answerKey?.correctOptionId === selectedOptionId;
      if (isCorrect) {
        correctCount++;
        if (q.skill) {
          skillsToAward.push(q.skill);
        }
      }
      responseRows.push({
        questionId: q.id,
        selectedOptionId,
        isCorrect,
      });
    }

    const totalQuestions = quiz.questions.length;
    const score = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;
    const passed = score >= quiz.passScore;

    const result = await this.prisma.$transaction(async (tx) => {
      const attempt = await tx.quizAttempt.create({
        data: {
          userId: user.id,
          quizId: quiz.id,
          score,
          passed,
          responses: {
            create: responseRows,
          },
        },
        include: {
          responses: {
            select: {
              questionId: true,
              selectedOptionId: true,
              isCorrect: true,
            },
          },
        },
      });

      const awardedSkills: Array<{ id: string; name: string; slug: string }> = [];
      let courseCompletion = {
        courseCompleted: false,
        certificate: null as unknown,
      };
      if (passed) {
        for (const skill of skillsToAward) {
          await tx.userSkill.upsert({
            where: { userId_skillId: { userId: user.id, skillId: skill.id } },
            update: { source: SkillSource.QUIZ },
            create: {
              userId: user.id,
              skillId: skill.id,
              source: SkillSource.QUIZ,
            },
          });
          awardedSkills.push(skill);
        }

        await tx.learningEvent.create({
          data: {
            userId: user.id,
            courseId,
            lessonId,
            eventType: LearningEventType.QUIZ_PASS,
            metadata: { quizId: quiz.id, score },
          },
        });

        const finalized = await evaluateAndFinalizeCourseCompletion(tx, {
          userId: user.id,
          courseId,
          enrollmentId: enrollment.id,
          currentStatus: enrollment.status,
        });
        courseCompletion = {
          courseCompleted: finalized.courseCompleted,
          certificate: finalized.certificate,
        };
      }

      return {
        attemptId: attempt.id,
        score,
        passed,
        passScore: quiz.passScore,
        correctCount,
        totalQuestions,
        responses: attempt.responses,
        awardedSkills,
        ...courseCompletion,
      };
    });

    if (result.passed && result.awardedSkills.length > 0) {
      await this.redis.delCacheKeys(`reco:user:${user.id}`, `reco:skillgap:${user.id}`);
    }
    if (result.passed) {
      await this.syncQueue.enqueueRecoEvent({
        userId: user.id,
        courseId,
        lessonId,
        eventType: LearningEventType.QUIZ_PASS,
      });
    }

    return result;
  }
}
