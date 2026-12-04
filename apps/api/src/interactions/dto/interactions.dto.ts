import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class RecordInteractionDto {
  @IsString()
  @MinLength(1)
  courseId!: string;

  @IsIn(['VIEW', 'RECO_IMPRESSION', 'RECO_CLICK'])
  eventType!: 'VIEW' | 'RECO_IMPRESSION' | 'RECO_CLICK';

  @IsOptional()
  @IsString()
  @MaxLength(80)
  placement?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  source?: string;
}

export class RecordImpressionsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(24)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  courseIds!: string[];

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  placement!: string;
}
