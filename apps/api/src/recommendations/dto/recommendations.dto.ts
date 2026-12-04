import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class RecommendQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number = 8;
}

export class RecommendSkillGapQueryDto extends RecommendQueryDto {
  @IsOptional()
  @IsString()
  targetSkills?: string;
}
