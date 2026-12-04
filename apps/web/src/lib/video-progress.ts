export function computeRequiredVideoSeconds(durationSeconds?: number | null): number {
  if (!durationSeconds || durationSeconds <= 0) {
    return 0;
  }
  return Math.ceil(durationSeconds * 0.9);
}
