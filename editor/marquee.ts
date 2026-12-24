/** A point of the Scene view, in pixels. */
export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  min: Point;
  max: Point;
}

export function rectBetween(a: Point, b: Point): Rect {
  return {
    min: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) },
    max: { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) },
  };
}

/** Whether a rectangle touches the smallest convex form around some points. */
export function touches({ min, max }: Rect, points: readonly Point[]): boolean {
  const hull = hullOf(points);
  if (hull.length === 0) return false;
  const corners: Point[] = [min, { x: max.x, y: min.y }, max, { x: min.x, y: max.y }];
  // Two convex forms are apart if there is a gap between them, seen along one of their sides.
  const directions = [
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    ...hull.map((a, i) => {
      const b = hull[(i + 1) % hull.length]!;
      return { x: a.y - b.y, y: b.x - a.x };
    }),
  ];
  return directions.every((direction) => {
    const along = ({ x, y }: Point): number => x * direction.x + y * direction.y;
    const [a, b] = [corners.map(along), hull.map(along)];
    return Math.max(...a) >= Math.min(...b) && Math.max(...b) >= Math.min(...a);
  });
}

/** The outermost points, in order (monotone chain). */
function hullOf(points: readonly Point[]): Point[] {
  const sorted = points.toSorted((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) return sorted;
  const half = (list: readonly Point[]): Point[] => {
    const chain: Point[] = [];
    for (const point of list) {
      while (chain.length > 1 && !turnsLeft(chain.at(-2)!, chain.at(-1)!, point)) chain.pop();
      chain.push(point);
    }
    return chain.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.toReversed())];
}

function turnsLeft(a: Point, b: Point, c: Point): boolean {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0;
}
