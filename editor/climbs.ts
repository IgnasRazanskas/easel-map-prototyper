import { boundsOf, cellRange, centerOf, round, type Axis, type Box } from './boxes';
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
/** Closer than this is the same place. */
const NEAR = 1e-3;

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
  const count = countOf(rise, height);
  return Array.from({ length: count }, (_, i) => {
    const top = climb.low + (rise * (i + 1)) / count;
    const bottom = solid ? climb.low : climb.low + (rise * i) / count;
    const start = climb.to - climb.sign * depth * (count - i);
    return boxAlong(climb, start, start + climb.sign * depth, bottom, top);
  });
}

function countOf(rise: number, height: number): number {
  return Math.min(MAX_STEPS, Math.max(1, Math.ceil(rise / height - 1e-4)));
}

/** Starts the tag of stairs that remembers what cannot be seen: the most that a step may rise. */
const STEPS = 'map-steps';

export const isStepsTag = (tag: string): boolean => tag.startsWith(`${STEPS} `);

/** Such as `map-steps +x 0.2`: where the stairs go up, and the step height that was asked for. */
export function stepsTagOf({ axis, sign }: Climb, { height }: StepSize): string {
  return `${STEPS} ${sign === 1 ? '+' : '-'}${axis === 0 ? 'x' : 'z'} ${round(height)}`;
}

/**
 * Finds out from which plan `stepsOf` made these boxes.
 * @param boxes From the lowest up.
 * @param tags Of the stairs. Those from older versions of this package have none about the steps.
 * @returns Null if they are not whole stairs any more, such as after a cut.
 */
export function stairsFrom(
  boxes: readonly Box[],
  tags: readonly string[],
): { climb: Climb; steps: StepSize } | null {
  const [first, second] = boxes;
  if (!first) return null;
  const [, way = '', most] = tags.find(isStepsTag)?.split(' ') ?? [];
  let axis: 0 | 2 = way.endsWith('z') ? 2 : 0;
  let sign: 1 | -1 = way.startsWith('-') ? -1 : 1;
  if (second) {
    const [a, b] = [centerOf(first), centerOf(second)];
    axis = Math.abs(b[0] - a[0]) > Math.abs(b[2] - a[2]) ? 0 : 2;
    sign = b[axis] > a[axis] ? 1 : -1;
  } else if (!way) return null;
  const { min, max } = boundsOf(boxes);
  const other = axis === 0 ? 2 : 0;
  const [from, to] = sign === 1 ? [min[axis], max[axis]] : [max[axis], min[axis]];
  const [low, high] = [min[1], max[1]];
  const climb: Climb = { axis, sign, from, to, low, high, sides: [min[other], max[other]] };
  const asked = Number(most);
  const isAsked = asked > 0 && countOf(high - low, asked) === boxes.length;
  const steps: StepSize = {
    height: isAsked ? asked : (high - low) / boxes.length,
    depth: (max[axis] - min[axis]) / boxes.length,
    solid: !second || second.min[1] - low < NEAR,
  };
  const wanted = stepsOf(climb, steps);
  const isWhole =
    wanted.length === boxes.length && wanted.every((box, i) => isSameBox(box, boxes[i]!));
  return isWhole ? { climb, steps } : null;
}

function isSameBox(a: Box, b: Box): boolean {
  const isNear = (p: Vec3, q: Vec3): boolean => p.every((v, i) => Math.abs(v - q[i]!) < NEAR);
  return isNear(a.min, b.min) && isNear(a.max, b.max);
}

/** The one piece of a slope, in the space of its object. */
export interface Slope {
  /** Along which it goes up, and whether towards higher or lower values. */
  axis: 0 | 2;
  sign: 1 | -1;
  /** Its middle. */
  position: Vec3;
  /** From side to side, up, and along the axis. The piece is turned, so this is also its scale. */
  size: Vec3;
}

/** @param rotation As `turnOf` gave it. @returns Null if the piece was turned another way. */
export function slopeFrom([x, y, z]: Vec3, position: Vec3, size: Vec3): Slope | null {
  const quarters = y / 90;
  const quarter = Math.round(quarters);
  if (x !== 0 || z !== 0 || Math.abs(quarters - quarter) > NEAR) return null;
  const turn = ((quarter % 4) + 4) % 4;
  return { axis: turn % 2 === 0 ? 2 : 0, sign: turn < 2 ? 1 : -1, position, size };
}

/** Where the high end of a slope is on its axis. */
export function slopeEnd({ axis, sign, position, size }: Slope): number {
  return position[axis] + (sign * size[2]) / 2;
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
export function slopeLines(
  { min, max }: Box,
  { axis, sign }: Pick<Climb, 'axis' | 'sign'>,
): [Vec3, Vec3][] {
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
