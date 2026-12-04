import assert from 'node:assert/strict';
import test from 'node:test';
import { filterNewImpressions } from './reco-impressions.ts';

void test('filterNewImpressions deduplicates repeated renders per user, placement, and courseId', () => {
  const seen = new Set<string>();

  const first = filterNewImpressions('u1', 'home-recommended', ['c1', 'c2'], seen);
  assert.deepEqual(first, ['c1', 'c2']);

  // Rerender with same items produces zero new impressions
  const rerender = filterNewImpressions('u1', 'home-recommended', ['c1', 'c2'], seen);
  assert.deepEqual(rerender, []);

  // Different placement for same course IS counted
  const otherPlacement = filterNewImpressions('u1', 'home-skillgap', ['c1', 'c3'], seen);
  assert.deepEqual(otherPlacement, ['c1', 'c3']);
});
