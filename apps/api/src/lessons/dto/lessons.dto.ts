import { LessonType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class CreateQuizQuestionDto {
  @IsString()
  @MinLength(3)
  prompt!: string;

  @IsArray()
  @ArrayMinSize(2)
  @IsString({ each: true })
  options!: string[];

  @Type(() => Number)
  @IsInt()
  @Min(0)
  correctOptionIndex!: number;

  @IsOptional()
  @IsString()
  skillSlug?: string;
}

export class CreateQuizDto {
  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  passScore?: number = 70;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateQuizQuestionDto)
  questions!: CreateQuizQuestionDto[];
}

export class CreateLessonDto {
  @IsOptional()
  @IsString()
  moduleId?: string;

  @IsString()
  @MinLength(2)
  title!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  order!: number;

  @IsEnum(LessonType)
  type!: LessonType;

  @IsOptional()
  @IsString()
  videoUrl?: string;

  @IsOptional()
  @IsString()
  contentMarkdown?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  durationSeconds?: number = 0;

  @IsOptional()
  @IsBoolean()
  isFreePreview?: boolean = false;

  @IsOptional()
  @ValidateNested()
  @Type(() => CreateQuizDto)
  quiz?: CreateQuizDto;
}

export class UpdateLessonDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  title?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  order?: number;

  @IsOptional()
  @IsEnum(LessonType)
  type?: LessonType;

  @IsOptional()
  @IsString()
  videoUrl?: string;

  @IsOptional()
  @IsString()
  contentMarkdown?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  durationSeconds?: number;

  @IsOptional()
  @IsBoolean()
  isFreePreview?: boolean;
}

export class QuizAnswerSubmissionDto {
  @IsString()
  @MinLength(1)
  questionId!: string;

  @IsString()
  @MinLength(1)
  optionId!: string;
}

export class SubmitQuizDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => QuizAnswerSubmissionDto)
  answers!: QuizAnswerSubmissionDto[];
}
