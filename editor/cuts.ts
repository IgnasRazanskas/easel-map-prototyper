import {
  boundsOf,
  cellRange,
  lineFrom,
  overlaps,
  replace,
  sizeOf,
  type Axis,
  type Box,
} from './boxes';
import type { Vec3 } from './easel';

/** How much a step of the wheel changes the depth, in metres. */
const DEPTH_STEP = 0.1;

/** A rectangle on a side of one of the boxes of a block. All of it is in the space of the block. */
export interface Cut {
  /** All boxes of the block. */
  boxes: readonly Box[];
  /** The direction in which it goes into the block. */
  axis: Axis;
  /** Whether it goes towards lower values, because the side is at the upper end of its box. */
  isAtMax: boolean;
  /** Where the side is on the axis. */
  side: number;
  /** Two places on the side, opposite corners of the rectangle. */
  start: Vec3;
  end: Vec3;
}

/**
 * What a cut takes away: the cells of the grid from the side inwards, only as far as there is
 * something in them. So on stairs it is as large as the steps that it cuts, not as all of them.
 * @param depth In metres, or 0 to go through.
 * @returns Null if there is nothing to cut.
 */
export function holeOf(cut: Cut, grid: number, depth: number): Box | null {
  const { boxes, axis, isAtMax, side, start, end } = cut;
  if (boxes.length === 0) return null;
  const bounds = boundsOf(boxes);
  let { min, max } = bounds;
  for (const other of ([0, 1, 2] as const).filter((a) => a !== axis)) {
    const range = cellRange(start[other], end[other], grid, bounds.min[other]);
    min = replace(min, other, range[0]);
    max = replace(max, other, range[1]);
  }
  if (isAtMax) {
    max = replace(max, axis, side);
    if (depth > 0) min = replace(min, axis, Math.max(min[axis], side - depth));
  } else {
    min = replace(min, axis, side);
    if (depth > 0) max = replace(max, axis, Math.min(max[axis], side + depth));
  }
  return trim({ min, max }, boxes);
}

/**
 * The depth some steps deeper, or less deep if `steps` is negative. It counts from what the cut goes
 * through, and is 0 again when it reaches the other side.
 */
export function deeper(cut: Cut, grid: number, depth: number, steps: number): number {
  const hole = holeOf(cut, grid, 0);
  if (!hole) return depth;
  const through = sizeOf(hole)[cut.axis];
  const from = depth === 0 ? through : Math.min(depth, through);
  const next = Math.max(DEPTH_STEP, lineFrom(from, steps, DEPTH_STEP));
  return next < through ? next : 0;
}

/** The part of a hole that has something in it. */
function trim(hole: Box, boxes: readonly Box[]): Box | null {
  const cut = boxes.filter((box) => overlaps(box, hole));
  if (cut.length === 0) return null;
  const { min, max } = boundsOf(cut);
  return {
    min: hole.min.map((value, i) => Math.max(value, min[i]!)) as Vec3,
    max: hole.max.map((value, i) => Math.min(value, max[i]!)) as Vec3,
  };
}
