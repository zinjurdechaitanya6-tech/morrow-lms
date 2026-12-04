import { BadRequestException, Injectable } from '@nestjs/common';
import { LearningEventType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AnalyticsQueryDto } from './dto/analytics.dto';

export interface RateMetric {
  rate: number;
  numerator: number;
  denominator: number;
  numeratorLabel: string;
  denominatorLabel: string;
}

export interface PlacementCtrMetric {
  placement: string;
  impressions: number;
  clicks: number;
  ctr: number;
}

export interface AnalyticsOverviewResponse {
  range: {
    from: string;
    to: string;
  };
  metrics: {
    courseCtr: RateMetric;
    enrollmentConversion: RateMetric;
    lessonCompletionRate: RateMetric;
    quizPassRate: RateMetric;
    recommendationCtr: RateMetric;
  };
  recommendationByPlacement: PlacementCtrMetric[];
}

const CATALOG_PLACEMENTS = new Set(['catalog', 'explore']);

function safeRate(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Number((numerator / denominator).toFixed(4));
}

function parseDateRange(from?: string, to?: string): { fromDate: Date; toDate: Date } {
  const now = new Date();
  const toDate = to
    ? to.length === 10
      ? new Date(`${to}T23:59:59.999Z`)
      : new Date(to)
    : now;

  const defaultFrom = new Date(toDate.getTime() - 30 * 24 * 60 * 60 * 1000);
  const fromDate = from ? new Date(from) : defaultFrom;

  if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
    throw new BadRequestException('Invalid date range parameters');
  }
  if (fromDate > toDate) {
    throw new BadRequestException('`from` date must be before or equal to `to` date');
  }
  return { fromDate, toDate };
}

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async getOverview(query: AnalyticsQueryDto): Promise<AnalyticsOverviewResponse> {
    const { fromDate, toDate } = parseDateRange(query.from, query.to);
    const createdAtFilter = { gte: fromDate, lte: toDate };

    const [
      courseViews,
      enrollmentsCount,
      completedLessons,
      startedLessons,
      passedQuizzes,
      totalQuizAttempts,
      cardEvents,
    ] = await Promise.all([
      this.prisma.learningEvent.count({
        where: { eventType: LearningEventType.VIEW, createdAt: createdAtFilter },
      }),
      this.prisma.enrollment.count({
        where: { enrolledAt: createdAtFilter },
      }),
      this.prisma.lessonProgress.count({
        where: { completed: true, completedAt: createdAtFilter },
      }),
      this.prisma.lessonProgress.count({
        where: { updatedAt: createdAtFilter },
      }),
      this.prisma.quizAttempt.count({
        where: { passed: true, createdAt: createdAtFilter },
      }),
      this.prisma.quizAttempt.count({
        where: { createdAt: createdAtFilter },
      }),
      this.prisma.learningEvent.findMany({
        where: {
          eventType: {
            in: [LearningEventType.RECO_IMPRESSION, LearningEventType.RECO_CLICK],
          },
          createdAt: createdAtFilter,
        },
        select: {
          eventType: true,
          metadata: true,
        },
      }),
    ]);

    let totalCourseImpressions = 0;
    let totalCourseClicks = 0;
    let recoImpressions = 0;
    let recoClicks = 0;
    const recoPlacementCounts = new Map<string, { impressions: number; clicks: number }>();

    for (const evt of cardEvents) {
      const meta =
        evt.metadata && typeof evt.metadata === 'object' && !Array.isArray(evt.metadata)
          ? (evt.metadata as Record<string, unknown>)
          : {};
      const placement =
        typeof meta.placement === 'string' && meta.placement.trim().length > 0
          ? meta.placement.trim()
          : 'unknown';

      const isImpression = evt.eventType === LearningEventType.RECO_IMPRESSION;
      const isClick = evt.eventType === LearningEventType.RECO_CLICK;

      if (isImpression) totalCourseImpressions += 1;
      if (isClick) totalCourseClicks += 1;

      if (!CATALOG_PLACEMENTS.has(placement)) {
        if (isImpression) recoImpressions += 1;
        if (isClick) recoClicks += 1;
        const entry = recoPlacementCounts.get(placement) ?? { impressions: 0, clicks: 0 };
        if (isImpression) entry.impressions += 1;
        if (isClick) entry.clicks += 1;
        recoPlacementCounts.set(placement, entry);
      }
    }

    const recommendationByPlacement: PlacementCtrMetric[] = Array.from(
      recoPlacementCounts.entries(),
    )
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([placement, counts]) => ({
        placement,
        impressions: counts.impressions,
        clicks: counts.clicks,
        ctr: safeRate(counts.clicks, counts.impressions),
      }));

    return {
      range: {
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
      },
      metrics: {
        courseCtr: {
          rate: safeRate(totalCourseClicks, totalCourseImpressions),
          numerator: totalCourseClicks,
          denominator: totalCourseImpressions,
          numeratorLabel: 'Tracked course-card clicks (RECO_CLICK across all placements)',
          denominatorLabel: 'Tracked course-card impressions (RECO_IMPRESSION across all placements)',
        },
        enrollmentConversion: {
          rate: safeRate(enrollmentsCount, courseViews),
          numerator: enrollmentsCount,
          denominator: courseViews,
          numeratorLabel: 'New enrollments',
          denominatorLabel: 'Course detail VIEW events',
        },
        lessonCompletionRate: {
          rate: safeRate(completedLessons, startedLessons),
          numerator: completedLessons,
          denominator: startedLessons,
          numeratorLabel: 'Completed lesson progress records',
          denominatorLabel: 'Active/started lesson progress records',
        },
        quizPassRate: {
          rate: safeRate(passedQuizzes, totalQuizAttempts),
          numerator: passedQuizzes,
          denominator: totalQuizAttempts,
          numeratorLabel: 'Passed quiz attempts',
          denominatorLabel: 'Total quiz attempts',
        },
        recommendationCtr: {
          rate: safeRate(recoClicks, recoImpressions),
          numerator: recoClicks,
          denominator: recoImpressions,
          numeratorLabel: 'Recommendation-placement clicks (RECO_CLICK)',
          denominatorLabel: 'Recommendation-placement impressions (RECO_IMPRESSION)',
        },
      },
      recommendationByPlacement,
    };
  }
}
