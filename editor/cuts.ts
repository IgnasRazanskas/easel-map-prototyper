import {
  boundsOf,
  cellRange,
  centerOf,
  lineFrom,
  overlaps,
  replace,
  round,
  type Axis,
  type Box,
} from './boxes';
import type { Vec3 } from './easel';

/** How much a step of the wheel changes the depth, in metres. */
const DEPTH_STEP = 0.1;

/** A rectangle or circle on a side of one of the boxes of a block. All of it is in the space of the block. */
export interface Cut {
  /** All boxes of the block. */
  boxes: readonly Box[];
  /** The direction in which it goes into the block. */
  axis: Axis;
  /** Whether it goes towards lower values, because the side is at the upper end of its box. */
  isAtMax: boolean;
  /** Where the side is on the axis. The depth counts from here. */
  side: number;
  /** Where the hole starts on the axis, if that is not at the side. */
  front?: number;
  /** Whether it is a circle. */
  isRound?: boolean;
  /** Two places on the side: opposite corners of the rectangle, or the middle and edge of the circle. */
  start: Vec3;
  end: Vec3;
}

/**
 * The circle that is dragged from its middle to its edge, on two axes. The middle is on a line of the
 * grid or halfway between two, and the circle is one or more cells wide.
 * @param origin Where the grid starts.
 * @param middle A place that it also snaps to.
 * @returns From where to where it goes on each of the axes.
 */
export function circleRange(
  start: Readonly<Vec3>,
  end: Readonly<Vec3>,
  axes: readonly [Axis, Axis],
  grid: number,
  origin: Readonly<Vec3> = [0, 0, 0],
  middle: Readonly<Vec3> = origin,
): [[number, number], [number, number]] {
  const half = grid / 2;
  const [u, v] = axes.map((axis) => {
    if (Math.abs(start[axis] - middle[axis]) <= half / 2) return middle[axis];
    return origin[axis] + Math.round((start[axis] - origin[axis]) / half) * half;
  }) as [number, number];
  const reach = Math.hypot(end[axes[0]] - u, end[axes[1]] - v);
  const radius = Math.max(1, Math.round(reach / half)) * half;
  return [
    [round(u - radius), round(u + radius)],
    [round(v - radius), round(v + radius)],
  ];
}

/**
 * What a cut takes away: the cells of the grid from the side inwards, only as far as there is
 * something in them. So on stairs it is as large as the steps that it cuts, not as all of them.
 * @param depth In metres, or 0 to go through.
 * @returns The box that the hole fills, or that a round hole is in. Null if there is nothing to cut.
 */
export function holeOf(cut: Cut, grid: number, depth: number): Box | null {
  const { boxes, axis, isAtMax, side, front = side, isRound = false, start, end } = cut;
  if (boxes.length === 0) return null;
  const bounds = boundsOf(boxes);
  let { min, max } = bounds;
  const axes = ([0, 1, 2] as const).filter((other) => other !== axis) as [Axis, Axis];
  const ranges = isRound
    ? circleRange(start, end, axes, grid, bounds.min, centerOf(bounds))
    : axes.map((other) => cellRange(start[other], end[other], grid, bounds.min[other]));
  axes.forEach((other, i) => {
    min = replace(min, other, ranges[i]![0]);
    max = replace(max, other, ranges[i]![1]);
  });
  if (isAtMax) {
    max = replace(max, axis, front);
    if (depth > 0) min = replace(min, axis, Math.max(min[axis], side - depth));
  } else {
    min = replace(min, axis, front);
    if (depth > 0) max = replace(max, axis, Math.min(max[axis], side + depth));
  }
  // A circle keeps its form where it sticks out.
  return trim({ min, max }, boxes, isRound ? [axis] : [0, 1, 2]);
}

/**
 * The depth some steps deeper, or less deep if `steps` is negative. It counts from what the cut goes
 * through, and is 0 again when it reaches the other side.
 */
export function deeper(cut: Cut, grid: number, depth: number, steps: number): number {
  const hole = holeOf(cut, grid, 0);
  if (!hole) return depth;
  const { axis, isAtMax, side } = cut;
  const through = round(isAtMax ? side - hole.min[axis] : hole.max[axis] - side);
  const from = depth === 0 ? through : Math.min(depth, through);
  const next = Math.max(DEPTH_STEP, lineFrom(from, steps, DEPTH_STEP));
  return next < through ? next : 0;
}

/** The part of a hole that has something in it, on some axes. */
function trim(hole: Box, boxes: readonly Box[], axes: readonly Axis[]): Box | null {
  const cut = boxes.filter((box) => overlaps(box, hole));
  if (cut.length === 0) return null;
  const bounds = boundsOf(cut);
  return axes.reduce(
    ({ min, max }, axis) => ({
      min: replace(min, axis, Math.max(min[axis], bounds.min[axis])),
      max: replace(max, axis, Math.min(max[axis], bounds.max[axis])),
    }),
    hole,
  );
}
