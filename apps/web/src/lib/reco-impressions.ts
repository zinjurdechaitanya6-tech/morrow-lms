export function filterNewImpressions(
  userId: string,
  placement: string,
  courseIds: string[],
  seenKeys: Set<string>,
): string[] {
  const fresh: string[] = [];
  for (const courseId of courseIds) {
    const key = `${userId}:${placement}:${courseId}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      fresh.push(courseId);
    }
  }
  return fresh;
}
