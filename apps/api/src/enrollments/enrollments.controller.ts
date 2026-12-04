import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { AuthUser } from '../common/types/auth-user.type';
import { CreateEnrollmentDto } from './dto/enrollments.dto';
import { EnrollmentsService } from './enrollments.service';

@Controller('enrollments')
@UseGuards(JwtAuthGuard)
export class EnrollmentsController {
  constructor(private readonly enrollmentsService: EnrollmentsService) {}

  @Post()
  enroll(@CurrentUser() user: AuthUser, @Body() dto: CreateEnrollmentDto) {
    return this.enrollmentsService.enroll(user, dto.courseId);
  }

  @Get('me')
  listMyEnrollments(@CurrentUser() user: AuthUser) {
    return this.enrollmentsService.listMyEnrollments(user.id);
  }

  @Get(':courseId')
  getEnrollmentForCourse(
    @CurrentUser() user: AuthUser,
    @Param('courseId') courseId: string,
  ) {
    return this.enrollmentsService.getEnrollmentForCourse(user.id, courseId);
  }
}
