import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { Role } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../common/guards/optional-jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { AuthUser } from '../common/types/auth-user.type';
import { CreateLessonDto, SubmitQuizDto, UpdateLessonDto } from './dto/lessons.dto';
import { LessonsService } from './lessons.service';

@Controller()
export class LessonsController {
  constructor(private readonly lessonsService: LessonsService) {}

  @Get('courses/:courseId/lessons')
  @UseGuards(OptionalJwtAuthGuard)
  listCourseLessons(
    @Param('courseId') courseId: string,
    @CurrentUser() user: AuthUser | null,
  ) {
    return this.lessonsService.listCourseLessons(courseId, user ?? null);
  }

  @Get('lessons/:id')
  @UseGuards(JwtAuthGuard)
  getLesson(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.lessonsService.getLessonById(id, user);
  }

  @Post('courses/:courseId/lessons')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  createLesson(
    @Param('courseId') courseId: string,
    @Body() dto: CreateLessonDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lessonsService.createLesson(courseId, dto, user);
  }

  @Patch('lessons/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  updateLesson(
    @Param('id') id: string,
    @Body() dto: UpdateLessonDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lessonsService.updateLesson(id, dto, user);
  }

  @Post('lessons/:id/quiz/submit')
  @UseGuards(JwtAuthGuard)
  submitQuiz(
    @Param('id') id: string,
    @Body() dto: SubmitQuizDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lessonsService.submitQuiz(id, dto, user);
  }
}
