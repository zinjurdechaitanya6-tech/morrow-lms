import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { AuthUser } from '../common/types/auth-user.type';
import { RecordProgressEventDto } from './dto/progress.dto';
import { ProgressService } from './progress.service';

@Controller('progress')
@UseGuards(JwtAuthGuard)
export class ProgressController {
  constructor(private readonly progressService: ProgressService) {}

  @Get('me')
  getMyProgress(@CurrentUser() user: AuthUser) {
    return this.progressService.getMyProgress(user.id);
  }

  @Get('certificates')
  listCertificates(@CurrentUser() user: AuthUser) {
    return this.progressService.listCertificates(user.id);
  }

  @Get('certificates/:id')
  getCertificate(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.progressService.getCertificateById(id, user);
  }

  @Get('courses/:courseId')
  getCourseProgress(
    @Param('courseId') courseId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.progressService.getCourseProgress(user.id, courseId);
  }

  @Post('events')
  recordEvent(@CurrentUser() user: AuthUser, @Body() dto: RecordProgressEventDto) {
    return this.progressService.recordProgressEvent(user.id, dto);
  }
}
