import { boundsOf, boxAround, centerOf, round, sizeOf, type Axis, type Box } from './boxes';
import {
  stepsTagOf,
  slopeEnd,
  stepsOf,
  widthOf,
  type Climb,
  type Slope,
  type StepSize,
} from './climbs';
import type { Vec3 } from './easel';
import { cutShape, solidShape, tagsOf, type Shape, type Solid } from './solids';

/** What can be set about an object that is already there, in metres. */
export type Size = 'width' | 'height' | 'depth' | 'radius' | 'length' | 'stepHeight' | 'stepDepth';

/** What an object is, read from its pieces. */
export type Form =
  | { kind: 'block'; shapes: readonly Shape[] }
  | { kind: 'cylinder'; shapes: readonly [Shape] }
  | { kind: 'stairs'; climb: Climb; steps: StepSize }
  | { kind: 'slope'; slope: Slope };

/** What the pieces of an object become. */
export interface Change {
  /** In the order of the pieces, with null for one that goes away. More than before are new. */
  shapes?: (Shape | null)[];
  /** Instead of shapes, for the one piece of a slope. */
  slope?: Slope;
  /** What stairs remember about their steps. */
  tag?: string;
}

/** Closer than this is the same place. */
const NEAR = 1e-3;
/** Thinner than this is nothing. */
const THIN = 1e-4;

/**
 * The sizes of an object in the world. One is NaN if it is not the same all around.
 * @param scale How long a metre along each axis of the object is in the world.
 */
export function sizesOf(form: Form, scale: Readonly<Vec3>): Partial<Record<Size, number>> {
  const at = (axis: Axis, value: number): number => round(value * scale[axis]);
  switch (form.kind) {
    case 'block': {
      const [x, y, z] = sizeOf(boundsOfShapes(form.shapes));
      return { width: at(0, x), height: at(1, y), depth: at(2, z) };
    }
    case 'cylinder': {
      const [x, y, z] = sizeOf(form.shapes[0].base.box);
      const radius = at(0, x / 2);
      return { radius: Math.abs(at(2, z / 2) - radius) < NEAR ? radius : NaN, height: at(1, y) };
    }
    case 'stairs': {
      const { climb, steps } = form;
      return {
        width: at(climb.axis === 0 ? 2 : 0, widthOf(climb)),
        height: at(1, climb.high - climb.low),
        stepHeight: at(1, steps.height),
        stepDepth: at(climb.axis, steps.depth),
      };
    }
    case 'slope': {
      const { size, axis } = form.slope;
      const across = axis === 0 ? 2 : 0;
      return { width: at(across, size[0]), height: at(1, size[1]), length: at(axis, size[2]) };
    }
  }
}

/** @returns What the pieces become, or null if the object cannot have this size. */
export function withSize(
  form: Form,
  scale: Readonly<Vec3>,
  size: Size,
  value: number,
): Change | null {
  if (!(size in sizesOf(form, scale))) return null;
  const at = (axis: Axis): number => value / scale[axis];
  switch (form.kind) {
    case 'block':
    case 'cylinder': {
      const next = sizeOf(boundsOfShapes(form.shapes));
      if (size === 'radius') [next[0], next[2]] = [at(0) * 2, at(2) * 2];
      else {
        const axis = size === 'width' ? 0 : size === 'height' ? 1 : 2;
        next[axis] = at(axis);
      }
      const shapes = resize(form.shapes, next);
      return shapes && { shapes };
    }
    case 'stairs': {
      const { climb, steps } = form;
      const { axis, low, sides } = climb;
      const across = at(axis === 0 ? 2 : 0) / 2;
      const middle = (sides[0] + sides[1]) / 2;
      const changes: Partial<Record<Size, [Partial<Climb>, Partial<StepSize>]>> = {
        width: [{ sides: [middle - across, middle + across] }, {}],
        height: [{ high: low + at(1) }, {}],
        stepHeight: [{}, { height: at(1) }],
        stepDepth: [{}, { depth: at(axis) }],
      };
      const [ofClimb, ofSteps] = changes[size]!;
      return stairs({ ...climb, ...ofClimb }, { ...steps, ...ofSteps });
    }
    case 'slope': {
      const { slope } = form;
      const { axis, position } = slope;
      const next: Slope = { ...slope, position: [...position], size: [...slope.size] };
      if (size === 'width') next.size[0] = at(axis === 0 ? 2 : 0);
      if (size === 'height') {
        next.size[1] = at(1);
        next.position[1] += (next.size[1] - slope.size[1]) / 2;
      }
      if (size === 'length') {
        next.size[2] = at(axis);
        // It stays at the edge that it goes up to.
        next.position[axis] += slopeEnd(slope) - slopeEnd(next);
      }
      return { slope: next };
    }
  }
}

/** @returns Null if this is not about stairs. */
export function withSolid(form: Form, solid: boolean): Change | null {
  return form.kind === 'stairs' ? stairs(form.climb, { ...form.steps, solid }) : null;
}

function stairs(climb: Climb, steps: StepSize): Change {
  return {
    shapes: stepsOf(climb, steps).map((box) => solidShape(box)),
    tag: stepsTagOf(climb, steps),
  };
}

function boundsOfShapes(shapes: readonly Shape[]): Box {
  return boundsOf(shapes.map(({ base }) => base.box));
}

/**
 * Moves the sides of an object, and leaves what is inside where it is: a door keeps its size when its
 * wall gets higher. The bottom and the middle stay in place.
 * @returns Null for each shape that is not there any more, or only null if nothing would be left.
 */
export function resize(shapes: readonly Shape[], size: Readonly<Vec3>): (Shape | null)[] | null {
  const bounds = boundsOfShapes(shapes);
  const middle = centerOf(bounds);
  middle[1] = bounds.min[1] + size[1] / 2;
  const next = boxAround(middle, size);
  const resized = shapes.map((shape) => {
    const box = moveSides(shape.base.box, bounds, next);
    if (sizeOf(box).some((length) => length < THIN)) return null;
    return withBase(shape, box);
  });
  return resized.every((shape) => shape === null) ? null : resized;
}

/** A shape in another box, with the same cuts. Null if they leave nothing of it. */
function withBase(shape: Shape, box: Box): Shape | null {
  const { base } = shape;
  if (JSON.stringify(box) === JSON.stringify(base.box)) return shape;
  const cuts = shape.cuts.map(({ box: cut, round: axis }): Solid => {
    // Holes that go to the outside still do. Round ones keep their form.
    const min = [...cut.min] as Vec3;
    const max = [...cut.max] as Vec3;
    for (const i of axis === null ? ([0, 1, 2] as const) : [axis]) {
      if (Math.abs(min[i] - base.box.min[i]) < NEAR) min[i] = box.min[i];
      if (Math.abs(max[i] - base.box.max[i]) < NEAR) max[i] = box.max[i];
    }
    return { box: { min, max }, round: axis };
  });
  // The same form in another size needs no checks, which are slow.
  const same: Shape = { base: { box, round: base.round }, cuts };
  if (tagsOf(same).join() === tagsOf(shape).join()) return same;
  return cuts.reduce<Shape | null>(
    (rest, cut) => rest && cutShape(rest, cut),
    solidShape(box, base.round),
  );
}

/** Moves the sides of a box that are on the outside, and cuts off what is outside of the new one. */
function moveSides(box: Box, from: Box, to: Box): Box {
  const [min, max] = [[...box.min] as Vec3, [...box.max] as Vec3];
  for (const axis of [0, 1, 2] as const) {
    const [low, high] = [to.min[axis], to.max[axis]];
    const isLow = Math.abs(min[axis] - from.min[axis]) < NEAR;
    const isHigh = Math.abs(max[axis] - from.max[axis]) < NEAR;
    min[axis] = isLow ? low : Math.max(low, min[axis]);
    max[axis] = isHigh ? high : Math.min(high, max[axis]);
  }
  return { min, max };
}
