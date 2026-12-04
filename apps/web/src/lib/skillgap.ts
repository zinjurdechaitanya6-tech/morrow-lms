export interface CareerTargetPreset {
  id: string;
  label: string;
  skills: string[];
}

export const CAREER_TARGET_PRESETS: CareerTargetPreset[] = [
  { id: 'all', label: 'All open skills', skills: [] },
  {
    id: 'product-designer',
    label: 'Product Designer',
    skills: ['visual hierarchy', 'design systems', 'user research', 'accessibility'],
  },
  {
    id: 'product-manager',
    label: 'Product Manager',
    skills: ['product strategy', 'user research', 'prioritization', 'storytelling'],
  },
  {
    id: 'data-storyteller',
    label: 'Data Storyteller',
    skills: ['data analysis', 'data storytelling', 'dashboards', 'presenting'],
  },
  {
    id: 'ai-builder',
    label: 'AI Workflow Builder',
    skills: ['AI fluency', 'workflow design', 'automation', 'clear writing'],
  },
];

export const AVAILABLE_TARGET_SKILLS: string[] = [
  'visual hierarchy',
  'design systems',
  'accessibility',
  'product strategy',
  'user research',
  'prioritization',
  'data analysis',
  'dashboards',
  'AI fluency',
  'workflow design',
  'automation',
  'clear writing',
  'storytelling',
  'presenting',
];

export function selectCareerPreset(presetId: string): string[] {
  const preset = CAREER_TARGET_PRESETS.find((p) => p.id === presetId);
  return preset ? [...preset.skills] : [];
}

export function toggleTargetSkill(currentSkills: string[], skill: string): string[] {
  const normalized = skill.trim();
  if (!normalized) return currentSkills;
  return currentSkills.includes(normalized)
    ? currentSkills.filter((s) => s !== normalized)
    : [...currentSkills, normalized];
}

export function buildSkillGapPath(selectedSkills: string[], limit = 8): string {
  const params = new URLSearchParams();
  params.set('limit', String(limit));
  const cleaned = [...new Set(selectedSkills.map((s) => s.trim()).filter(Boolean))];
  if (cleaned.length > 0) {
    params.set('targetSkills', cleaned.join(','));
  }
  return `/recommendations/skillgap?${params.toString()}`;
}
