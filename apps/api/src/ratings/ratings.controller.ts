import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../common/guards/optional-jwt-auth.guard';
import { AuthUser } from '../common/types/auth-user.type';
import { CreateRatingDto, ListRatingsQueryDto, UpdateRatingDto } from './dto/ratings.dto';
import { RatingsService } from './ratings.service';

@Controller()
export class RatingsController {
  constructor(private readonly ratingsService: RatingsService) {}

  @Get('courses/:courseId/ratings')
  @UseGuards(OptionalJwtAuthGuard)
  listCourseRatings(
    @Param('courseId') courseId: string,
    @Query() query: ListRatingsQueryDto,
    @CurrentUser() user: AuthUser | null,
  ) {
    return this.ratingsService.listCourseRatings(courseId, query, user ?? null);
  }

  @Post('courses/:courseId/ratings')
  @UseGuards(JwtAuthGuard)
  upsertRating(
    @Param('courseId') courseId: string,
    @Body() dto: CreateRatingDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.ratingsService.upsertRating(courseId, dto, user);
  }

  @Patch('ratings/:id')
  @UseGuards(JwtAuthGuard)
  updateRating(
    @Param('id') id: string,
    @Body() dto: UpdateRatingDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.ratingsService.updateRating(id, dto, user);
  }

  @Delete('ratings/:id')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteRating(@Param('id') id: string, @CurrentUser() user: AuthUser): Promise<void> {
    await this.ratingsService.deleteRating(id, user);
  }
}
