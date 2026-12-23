export function seekTarget(position: number, delta: number, ranges: TimeRanges): number | undefined {
  const target = position + delta;
  if (!Number.isFinite(target)) return;
  let nearest: number | undefined;
  for (let i = 0; i < ranges.length; i++) {
    const start = ranges.start(i);
    const end = ranges.end(i);
    if (target >= start && target <= end) return target;
    const edge = target < start ? start : end;
    if (nearest === undefined || Math.abs(target - edge) < Math.abs(target - nearest)) nearest = edge;
  }
  return nearest;
}
