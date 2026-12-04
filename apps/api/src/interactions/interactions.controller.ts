import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { AuthUser } from '../common/types/auth-user.type';
import { RecordImpressionsDto, RecordInteractionDto } from './dto/interactions.dto';
import { InteractionsService } from './interactions.service';

@Controller('interactions')
@UseGuards(JwtAuthGuard)
export class InteractionsController {
  constructor(private readonly interactionsService: InteractionsService) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  recordInteraction(
    @CurrentUser() user: AuthUser,
    @Body() dto: RecordInteractionDto,
  ) {
    return this.interactionsService.recordView(user, dto);
  }

  @Post('impressions')
  @HttpCode(HttpStatus.ACCEPTED)
  recordImpressions(
    @CurrentUser() user: AuthUser,
    @Body() dto: RecordImpressionsDto,
  ) {
    return this.interactionsService.recordImpressions(user, dto);
  }
}
