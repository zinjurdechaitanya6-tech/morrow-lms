import { apiFetch, getStoredSession } from './api';
import { filterNewImpressions } from './reco-impressions';

export { filterNewImpressions };

export async function recordRecommendationImpressions(
  userId: string,
  placement: string,
  courseIds: string[],
  seenKeys: Set<string>,
): Promise<void> {
  if (!userId || courseIds.length === 0) return;
  const fresh = filterNewImpressions(userId, placement, courseIds, seenKeys);
  if (fresh.length === 0) return;

  await apiFetch('/interactions/impressions', {
    method: 'POST',
    body: JSON.stringify({ courseIds: fresh, placement }),
  }).catch(() => undefined);
}

export function recordRecommendationClick(courseId: string, placement?: string): void {
  if (!placement || !getStoredSession().accessToken) return;
  void apiFetch('/interactions', {
    method: 'POST',
    body: JSON.stringify({
      courseId,
      eventType: 'RECO_CLICK',
      placement,
    }),
  }).catch(() => undefined);
}
