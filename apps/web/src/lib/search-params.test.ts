import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSearchQueryParams } from './search-params.ts';

void test('buildSearchQueryParams serializes skills and tags alongside existing filters', () => {
  const params = buildSearchQueryParams({
    q: 'storytelling',
    category: 'Design',
    level: 'BEGINNER',
    skills: 'visual hierarchy, composition',
    tags: 'design, ai',
    minRating: '4.5',
    sort: 'rating',
    page: 2,
    limit: 9,
  });

  assert.equal(params.get('q'), 'storytelling');
  assert.equal(params.get('category'), 'Design');
  assert.equal(params.get('level'), 'BEGINNER');
  assert.equal(params.get('skills'), 'visual hierarchy, composition');
  assert.equal(params.get('tags'), 'design, ai');
  assert.equal(params.get('minRating'), '4.5');
  assert.equal(params.get('sort'), 'rating');
  assert.equal(params.get('page'), '2');
  assert.equal(params.get('limit'), '9');
});

void test('buildSearchQueryParams omits blank optional filters', () => {
  const params = buildSearchQueryParams({
    q: '   ',
    skills: '  ',
    tags: '',
  });

  assert.equal(params.has('q'), false);
  assert.equal(params.has('skills'), false);
  assert.equal(params.has('tags'), false);
  assert.equal(params.get('sort'), 'relevance');
  assert.equal(params.get('page'), '1');
});
