import { boundsOf, cellRange, round, type Axis, type Box } from './boxes';
import type { Vec3 } from './easel';
import { levelEdge, type Triangle } from './surfaces';

/** Where stairs or a slope go: from a lower surface to the edge of a higher one. */
export interface Climb {
  /** Along which it goes. */
  axis: 0 | 2;
  /** Whether it goes up towards higher or lower values of the axis. */
  sign: 1 | -1;
  /** On the axis: where the lower surface was pressed, and the edge of the higher one. */
  from: number;
  to: number;
  /** The heights of the surfaces. */
  low: number;
  high: number;
  /** From side to side, on the other axis. */
  sides: [number, number];
}

/** More steps than this are a mistake, and slow. */
const MAX_STEPS = 200;

/**
 * Finds the way between two points on surfaces, whichever is higher. It ends at the edge of the
 * higher surface that the lower point is in front of, and is as wide as the points are apart along
 * that edge. Null if both are at the same height.
 * @param width For points that are less than a cell of the grid apart along the edge.
 * @param triangles The level surfaces of the scene.
 */
export function planClimb(
  a: Readonly<Vec3>,
  b: Readonly<Vec3>,
  triangles: readonly Triangle[],
  { width, grid }: { width: number; grid: number },
): Climb | null {
  const [low, high] = a[1] < b[1] ? [a, b] : [b, a];
  if (high[1] - low[1] < 0.01) return null;
  const ways = ([0, 2] as const).map((axis) => {
    const sign = high[axis] >= low[axis] ? 1 : -1;
    const to = round(levelEdge(triangles, high, axis, sign === 1 ? -1 : 1));
    // How far the lower point is in front of this edge. It is below the surface if negative.
    return { axis, sign, to, room: (to - low[axis]) * sign } as const;
  });
  const [alongX, alongZ] = ways as [(typeof ways)[0], (typeof ways)[0]];
  const { axis, sign, to } = alongX.room >= alongZ.room ? alongX : alongZ;
  const other = axis === 0 ? 2 : 0;
  const side = Math.round((high[other] - width / 2) / grid) * grid;
  const isDiagonal = Math.abs(high[other] - low[other]) >= grid;
  return {
    axis,
    sign,
    from: round(Math.round(low[axis] / grid) * grid),
    to,
    low: round(low[1]),
    high: round(high[1]),
    sides: isDiagonal
      ? cellRange(low[other], high[other], grid)
      : [round(side), round(side + width)],
  };
}

export interface StepSize {
  /** The most that a step rises. All steps get the same height, so that the last one fits. */
  height: number;
  depth: number;
  /** Whether each step goes down to the lower surface. */
  solid: boolean;
}

/** The boxes of the steps from the lowest up. The last one is level with the higher surface. */
export function stepsOf(climb: Climb, { height, depth, solid }: StepSize): Box[] {
  const rise = climb.high - climb.low;
  const count = Math.min(MAX_STEPS, Math.max(1, Math.ceil(rise / height - 1e-4)));
  return Array.from({ length: count }, (_, i) => {
    const top = climb.low + (rise * (i + 1)) / count;
    const bottom = solid ? climb.low : climb.low + (rise * i) / count;
    const start = climb.to - climb.sign * depth * (count - i);
    return boxAlong(climb, start, start + climb.sign * depth, bottom, top);
  });
}

export function widthOf({ sides }: Climb): number {
  return round(sides[1] - sides[0]);
}

/** The box that a slope is in. Null if the lower point is not in front of the higher surface. */
export function slopeBox(climb: Climb): Box | null {
  const { from, to, sign, low, high } = climb;
  return (to - from) * sign < 0.01 ? null : boxAlong(climb, from, to, low, high);
}

function boxAlong({ axis, sides }: Climb, a: number, b: number, bottom: number, top: number): Box {
  const corner = (along: number, y: number, across: number): Vec3 =>
    axis === 0 ? [along, y, across] : [across, y, along];
  const corners = [corner(a, bottom, sides[0]), corner(b, top, sides[1])];
  return boundsOf(corners.map((point) => ({ min: point, max: point })));
}

/** The degrees around Y that turn a slope which rises towards +Z in the direction of a climb. */
export function turnOf({ axis, sign }: Climb): number {
  if (axis === 0) return sign * 90;
  return sign === 1 ? 0 : 180;
}

/** The lines around a slope in a box, for a preview. */
export function slopeLines({ min, max }: Box, { axis, sign }: Climb): [Vec3, Vec3][] {
  const other: Axis = axis === 0 ? 2 : 0;
  const [foot, end] = sign === 1 ? [min[axis], max[axis]] : [max[axis], min[axis]];
  const point = (along: number, y: number, across: number): Vec3 =>
    axis === 0 ? [along, y, across] : [across, y, along];
  const sides = [min[other], max[other]].map((across): [Vec3, Vec3, Vec3] => [
    point(foot, min[1], across),
    point(end, min[1], across),
    point(end, max[1], across),
  ]);
  const [left, right] = sides as [[Vec3, Vec3, Vec3], [Vec3, Vec3, Vec3]];
  return [0, 1, 2].flatMap((i): [Vec3, Vec3][] => {
    const next = (i + 1) % 3;
    return [
      [left[i]!, right[i]!],
      [left[i]!, left[next]!],
      [right[i]!, right[next]!],
    ];
  });
}
