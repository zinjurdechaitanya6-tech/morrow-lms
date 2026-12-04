import assert from 'node:assert/strict';
import test from 'node:test';
import { computeRequiredVideoSeconds as computeApiThreshold } from '../../../api/src/progress/course-completion.util.ts';
import { computeRequiredVideoSeconds as computeUiThreshold } from './video-progress.ts';

void test('UI and API 90% video completion thresholds agree across durations', () => {
  for (const durationSeconds of [0, 5, 10, 11, 60, 420]) {
    assert.equal(
      computeUiThreshold(durationSeconds),
      computeApiThreshold(durationSeconds),
      `Mismatch for durationSeconds=${durationSeconds}`,
    );
  }
  assert.equal(computeUiThreshold(5), 5);
  assert.equal(computeUiThreshold(0), 0);
  assert.equal(computeUiThreshold(null), 0);
});
