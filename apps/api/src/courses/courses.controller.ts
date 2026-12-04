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
import { Role } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../common/guards/optional-jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { AuthUser } from '../common/types/auth-user.type';
import { CoursesService } from './courses.service';
import { CreateCourseDto, ListCoursesQueryDto, UpdateCourseDto } from './dto/courses.dto';

@Controller('courses')
export class CoursesController {
  constructor(private readonly coursesService: CoursesService) {}

  @Get()
  listCourses(@Query() query: ListCoursesQueryDto) {
    return this.coursesService.listCourses(query);
  }

  @Get('wishlist')
  @UseGuards(JwtAuthGuard)
  getWishlist(@CurrentUser() user: AuthUser) {
    return this.coursesService.getWishlist(user.id);
  }

  @Get('manage')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  listManagedCourses(@CurrentUser() user: AuthUser) {
    return this.coursesService.listManagedCourses(user);
  }

  @Get(':id')
  @UseGuards(OptionalJwtAuthGuard)
  getCourse(@Param('id') id: string, @CurrentUser() user: AuthUser | null) {
    return this.coursesService.getCourseById(id, user ?? null);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  createCourse(@Body() dto: CreateCourseDto, @CurrentUser() user: AuthUser) {
    return this.coursesService.createCourse(dto, user);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  updateCourse(
    @Param('id') id: string,
    @Body() dto: UpdateCourseDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.coursesService.updateCourse(id, dto, user);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteCourse(@Param('id') id: string, @CurrentUser() user: AuthUser): Promise<void> {
    await this.coursesService.deleteCourse(id, user);
  }

  @Post(':id/wishlist')
  @UseGuards(JwtAuthGuard)
  addToWishlist(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.coursesService.addToWishlist(user.id, id);
  }

  @Delete(':id/wishlist')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeFromWishlist(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    await this.coursesService.removeFromWishlist(user.id, id);
  }
}
