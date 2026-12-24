import type { Vec3 } from './easel';

/** Aligned with the axes of its block. */
export interface Box {
  /** The corner with the lowest X, Y and Z. */
  min: Vec3;
  max: Vec3;
}

export type Axis = 0 | 1 | 2;

const AXES = [0, 1, 2] as const;
/** Thinner than this is a rounding error. */
const THIN = 1e-4;

export function centerOf({ min, max }: Box): Vec3 {
  return each((axis) => (min[axis] + max[axis]) / 2);
}

export function sizeOf({ min, max }: Box): Vec3 {
  return each((axis) => max[axis] - min[axis]);
}

/** The box around a point. */
export function boxAround(center: Readonly<Vec3>, size: Readonly<Vec3>): Box {
  return {
    min: each((axis) => center[axis] - size[axis] / 2),
    max: each((axis) => center[axis] + size[axis] / 2),
  };
}

/** The smallest box with all of these in it. */
export function boundsOf(boxes: readonly Box[]): Box {
  return {
    min: each((axis) => Math.min(...boxes.map(({ min }) => min[axis]))),
    max: each((axis) => Math.max(...boxes.map(({ max }) => max[axis]))),
  };
}

export function overlaps(a: Box, b: Box): boolean {
  return AXES.every((axis) => {
    const shared = Math.min(a.max[axis], b.max[axis]) - Math.max(a.min[axis], b.min[axis]);
    return shared > THIN;
  });
}

/** What is in both of two boxes that overlap. */
export function sharedBox(a: Box, b: Box): Box {
  return {
    min: each((axis) => Math.max(a.min[axis], b.min[axis])),
    max: each((axis) => Math.min(a.max[axis], b.max[axis])),
  };
}

/**
 * What is left of a box without what is in the hole: up to six boxes next to each other. The ones
 * beside the hole keep the full height, so a door leaves two posts and a lintel.
 */
export function subtract(box: Box, hole: Box): Box[] {
  if (!overlaps(box, hole)) return [box];
  const parts: Box[] = [];
  let rest = box;
  for (const axis of [0, 2, 1] as const) {
    const from = Math.max(rest.min[axis], hole.min[axis]);
    const to = Math.min(rest.max[axis], hole.max[axis]);
    if (from - rest.min[axis] > THIN) {
      parts.push({ min: rest.min, max: replace(rest.max, axis, from) });
    }
    if (rest.max[axis] - to > THIN) {
      parts.push({ min: replace(rest.min, axis, to), max: rest.max });
    }
    rest = { min: replace(rest.min, axis, from), max: replace(rest.max, axis, to) };
  }
  return parts;
}

/**
 * The cells of the grid between two places, both included.
 * @param origin Where the grid starts.
 */
export function cellRange(a: number, b: number, grid: number, origin = 0): [number, number] {
  // A place on a line belongs to the cell after it, also if it was rounded down a little.
  const cell = (value: number): number => Math.floor((value - origin) / grid + THIN);
  const [first, last] = [Math.min(cell(a), cell(b)), Math.max(cell(a), cell(b))];
  return [round(origin + first * grid), round(origin + (last + 1) * grid)];
}

/** The line of the grid that is some lines above a value, or below it if `lines` is negative. */
export function lineFrom(value: number, lines: number, grid: number): number {
  const line = lines > 0 ? Math.floor(value / grid + THIN) : Math.ceil(value / grid - THIN);
  return round((line + lines) * grid);
}

/** The axis along which a direction goes the most. */
export function mainAxis(direction: Readonly<Vec3>): Axis {
  const [x, y, z] = direction.map(Math.abs) as Vec3;
  if (y >= x && y >= z) return 1;
  return x >= z ? 0 : 2;
}

export function replace(point: Readonly<Vec3>, axis: Axis, value: number): Vec3 {
  return each((other) => (other === axis ? value : point[other]));
}

/** The two ends of each edge. */
export function edgesOf({ min, max }: Box): [Vec3, Vec3][] {
  const corner = (bits: number): Vec3 =>
    each((axis) => (bits & (1 << axis) ? max[axis] : min[axis]));
  return AXES.flatMap((axis) =>
    [0, 1, 2, 3, 4, 5, 6, 7]
      .filter((bits) => !(bits & (1 << axis)))
      .map((bits): [Vec3, Vec3] => [corner(bits), corner(bits | (1 << axis))]),
  );
}

/** Without the tiny errors of adding up steps like 0.1. */
export function round(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}

function each(value: (axis: Axis) => number): Vec3 {
  return [round(value(0)), round(value(1)), round(value(2))];
}
