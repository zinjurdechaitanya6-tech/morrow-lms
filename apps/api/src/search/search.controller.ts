import { Controller, Get, Query } from '@nestjs/common';
import { SearchCoursesQueryDto } from './dto/search.dto';
import { SearchService } from './search.service';

@Controller('search')
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get()
  search(@Query() query: SearchCoursesQueryDto) {
    return this.searchService.search(query);
  }
}
