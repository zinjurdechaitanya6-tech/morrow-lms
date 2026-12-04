import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { AuthUser } from '../common/types/auth-user.type';
import { RecommendQueryDto, RecommendSkillGapQueryDto } from './dto/recommendations.dto';
import { RecommendationsService } from './recommendations.service';

@Controller('recommendations')
@UseGuards(JwtAuthGuard)
export class RecommendationsController {
  constructor(private readonly recommendationsService: RecommendationsService) {}

  @Get('user')
  getUserRecommendations(
    @CurrentUser() user: AuthUser,
    @Query() query: RecommendQueryDto,
  ) {
    return this.recommendationsService.getUserRecommendations(user.id, query.limit);
  }

  @Get('similar/:courseId')
  getSimilarRecommendations(
    @Param('courseId') courseId: string,
    @Query() query: RecommendQueryDto,
  ) {
    return this.recommendationsService.getSimilarRecommendations(courseId, query.limit);
  }

  @Get('skillgap')
  getSkillGapRecommendations(
    @CurrentUser() user: AuthUser,
    @Query() query: RecommendSkillGapQueryDto,
  ) {
    return this.recommendationsService.getSkillGapRecommendations(
      user.id,
      query.targetSkills,
      query.limit,
    );
  }
}
