import type { CourseLevel } from './types';

export interface ExploreSearchFilters {
  q?: string;
  category?: string;
  level?: CourseLevel | '';
  skills?: string;
  tags?: string;
  minRating?: string;
  sort?: 'relevance' | 'rating' | 'popular' | 'newest';
  page?: number;
  limit?: number;
}

export function buildSearchQueryParams(filters: ExploreSearchFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q?.trim()) params.set('q', filters.q.trim());
  if (filters.category) params.set('category', filters.category);
  if (filters.level) params.set('level', filters.level);
  if (filters.skills?.trim()) params.set('skills', filters.skills.trim());
  if (filters.tags?.trim()) params.set('tags', filters.tags.trim());
  if (filters.minRating) params.set('minRating', filters.minRating);
  params.set('sort', filters.sort ?? 'relevance');
  params.set('page', String(filters.page ?? 1));
  params.set('limit', String(filters.limit ?? 9));
  return params;
}
