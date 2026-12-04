import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Min, MinLength } from 'class-validator';

export class RecordProgressEventDto {
  @IsString()
  @MinLength(1)
  courseId!: string;

  @IsOptional()
  @IsString()
  lessonId?: string;

  @IsIn(['WATCH', 'COMPLETE'])
  eventType!: 'WATCH' | 'COMPLETE';

  /** Watch-time delta in seconds recorded since the previous progress event. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  watchedSeconds?: number;
}
