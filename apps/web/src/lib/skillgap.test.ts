import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSkillGapPath,
  selectCareerPreset,
  toggleTargetSkill,
} from './skillgap.ts';

void test('buildSkillGapPath omits targetSkills when selection is empty', () => {
  assert.equal(buildSkillGapPath([], 8), '/recommendations/skillgap?limit=8');
});

void test('buildSkillGapPath serializes deduplicated comma-separated targetSkills', () => {
  const path = buildSkillGapPath(['visual hierarchy', 'design systems', 'visual hierarchy'], 8);
  assert.equal(
    path,
    '/recommendations/skillgap?limit=8&targetSkills=visual+hierarchy%2Cdesign+systems',
  );
});

void test('selectCareerPreset and toggleTargetSkill update target skill selection', () => {
  const presetSkills = selectCareerPreset('ai-builder');
  assert.deepEqual(presetSkills, ['AI fluency', 'workflow design', 'automation', 'clear writing']);

  const removed = toggleTargetSkill(presetSkills, 'automation');
  assert.deepEqual(removed, ['AI fluency', 'workflow design', 'clear writing']);

  const added = toggleTargetSkill(removed, 'dashboards');
  assert.deepEqual(added, ['AI fluency', 'workflow design', 'clear writing', 'dashboards']);

  assert.deepEqual(selectCareerPreset('all'), []);
});
