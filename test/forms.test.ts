import { expect, it } from 'vitest';
import { boundsOf, sizeOf, subtract, type Box } from '../editor/boxes';
import { slopeFrom, stairsFrom, stepsOf, stepsTagOf, type Climb } from '../editor/climbs';
import type { Vec3 } from '../editor/easel';
import { resize, sizesOf, withSize, withSolid, type Form } from '../editor/forms';
import { cutShape, solidShape, type Shape } from '../editor/solids';

const ONE: Vec3 = [1, 1, 1];
const WALL: Box = { min: [-2, 0, -0.25], max: [2, 3, 0.25] };
const DOOR: Box = { min: [-0.5, 0, -0.25], max: [0.5, 2, 0.25] };
const boxesOf = (shapes: readonly (Shape | null)[]): (Box | null)[] =>
  shapes.map((shape) => shape && shape.base.box);

it('keeps the size and place of a door when its wall is resized', () => {
  const wall = subtract(WALL, DOOR).map((box) => solidShape(box));
  const higher = boxesOf(resize(wall, [6, 4, 1])!);
  expect(higher).toEqual([
    { min: [-3, 0, -0.5], max: [-0.5, 4, 0.5] },
    { min: [0.5, 0, -0.5], max: [3, 4, 0.5] },
    { min: [-0.5, 2, -0.5], max: [0.5, 4, 0.5] },
  ]);
  // Lower than the door, nothing is left above it.
  expect(boxesOf(resize(wall, [4, 1.5, 0.5])!)).toEqual([
    { min: [-2, 0, -0.25], max: [-0.5, 1.5, 0.25] },
    { min: [0.5, 0, -0.25], max: [2, 1.5, 0.25] },
    null,
  ]);
  // As narrow as the door, there would be nothing at all.
  expect(resize(wall.slice(0, 2), [1, 3, 0.5])).toBeNull();
});

it('keeps the hole of a pipe, which still goes all the way through', () => {
  const outside: Box = { min: [-1, 0, -1], max: [1, 3, 1] };
  const hole: Box = { min: [-0.5, 0, -0.5], max: [0.5, 3, 0.5] };
  const pipe = cutShape(solidShape(outside, 1), { box: hole, round: 1 })!;
  const form: Form = { kind: 'cylinder', shapes: [pipe] };
  expect(sizesOf(form, ONE)).toEqual({ radius: 1, height: 3 });
  const higher = withSize(form, ONE, 'height', 5)!.shapes![0]!;
  expect(higher.cuts).toEqual([{ box: { min: [-0.5, 0, -0.5], max: [0.5, 5, 0.5] }, round: 1 }]);
  const wider = withSize(form, ONE, 'radius', 2)!.shapes![0]!;
  expect(wider).toEqual({
    base: { box: { min: [-2, 0, -2], max: [2, 3, 2] }, round: 1 },
    cuts: pipe.cuts,
  });
  // Not wider than its hole, there would be nothing left.
  expect(withSize(form, ONE, 'radius', 0.5)).toBeNull();
});

it('keeps round holes round when what is around them is resized', () => {
  const hole: Box = { min: [-0.5, 1, -0.25], max: [0.5, 2, 0.25] };
  const core = cutShape(solidShape(hole), { box: hole, round: 2 })!;
  const wall = [...subtract(WALL, hole).map((box) => solidShape(box)), core];
  const thicker = resize(wall, [4, 4, 2])!.at(-1)!;
  expect(sizeOf(thicker.base.box)).toEqual([1, 1, 2]);
  expect(thicker.cuts).toEqual([{ box: thicker.base.box, round: 2 }]);
});

it('shows and sets sizes in the world, also of scaled objects', () => {
  const form: Form = { kind: 'block', shapes: [solidShape(WALL)] };
  const scale: Vec3 = [1, 2, 1];
  expect(sizesOf(form, scale)).toEqual({ width: 4, height: 6, depth: 0.5 });
  const [box] = boxesOf(withSize(form, scale, 'height', 3)!.shapes!);
  expect(box).toEqual({ min: [-2, 0, -0.25], max: [2, 1.5, 0.25] });
  const oval: Form = { kind: 'cylinder', shapes: [solidShape(boundsOf([WALL]), 1)] };
  expect(sizesOf(oval, ONE).radius).toBeNaN();
  expect(withSize(form, ONE, 'radius', 1)).toBeNull();
});

const CLIMB: Climb = { axis: 2, sign: -1, from: 4, to: 1, low: 0, high: 3, sides: [-1, 1] };

it('finds the plan of stairs in all directions, also without a tag', () => {
  for (const axis of [0, 2] as const) {
    for (const sign of [1, -1] as const) {
      for (const solid of [true, false]) {
        const steps = { height: 0.23, depth: 0.3, solid };
        const climb = { ...CLIMB, axis, sign };
        const boxes = stepsOf(climb, steps);
        const found = stairsFrom(boxes, [stepsTagOf(climb, steps)])!;
        expect(found.climb).toMatchObject({ axis, sign, to: 1, low: 0, high: 3, sides: [-1, 1] });
        expect(found.steps).toMatchObject({ height: 0.23, solid });
        expect(found.steps.depth).toBeCloseTo(0.3);
        // What was asked for is not known then, but how high the steps are.
        expect(stairsFrom(boxes, [])!.steps.height).toBeCloseTo(3 / 14);
      }
    }
  }
});

it('does not take cut stairs for whole ones', () => {
  const boxes = stepsOf(CLIMB, { height: 0.5, depth: 0.3, solid: true });
  expect(stairsFrom(boxes.slice(0, -2), [])).not.toBeNull();
  expect(stairsFrom(boxes.toSpliced(2, 1), [])).toBeNull();
  expect(stairsFrom([], [])).toBeNull();
  // Only the tag tells where a single step goes up.
  expect(stairsFrom(boxes.slice(0, 1), [])).toBeNull();
  expect(stairsFrom(boxes.slice(0, 1), ['map-steps -z 0.5'])!.climb.axis).toBe(2);
});

it('changes the steps of stairs, which stay at their upper edge', () => {
  const steps = { height: 0.5, depth: 0.3, solid: true };
  const form: Form = { kind: 'stairs', climb: CLIMB, steps };
  expect(sizesOf(form, ONE)).toEqual({ width: 2, height: 3, stepHeight: 0.5, stepDepth: 0.3 });
  const deeper = withSize(form, ONE, 'stepDepth', 0.5)!;
  expect(boundsOf(deeper.shapes!.map((shape) => shape!.base.box))).toEqual({
    min: [-1, 0, 1],
    max: [1, 3, 4],
  });
  const lower = withSize(form, ONE, 'stepHeight', 0.25)!;
  expect(lower.shapes).toHaveLength(12);
  expect(lower.tag).toBe('map-steps -z 0.25');
  expect(withSize(form, ONE, 'height', 4)!.shapes).toHaveLength(8);
  const open = withSolid(form, false)!.shapes!;
  expect(open.at(-1)!.base.box.min[1]).toBe(2.5);
  expect(withSolid({ kind: 'block', shapes: [solidShape(WALL)] }, false)).toBeNull();
});

it('changes a slope, which stays at its upper edge and its foot', () => {
  const slope = slopeFrom([0, -90, 0], [0, 1.5, 0], [2, 3, 6])!;
  expect(slope).toMatchObject({ axis: 0, sign: -1 });
  const form: Form = { kind: 'slope', slope };
  expect(sizesOf(form, ONE)).toEqual({ width: 2, height: 3, length: 6 });
  expect(withSize(form, ONE, 'length', 4)!.slope!.position).toEqual([-1, 1.5, 0]);
  expect(withSize(form, ONE, 'height', 5)!.slope).toMatchObject({
    position: [0, 2.5, 0],
    size: [2, 5, 6],
  });
  expect(slopeFrom([0, 45, 0], [0, 0, 0], ONE)).toBeNull();
  expect([0, 90, 180, 270].map((turn) => slopeFrom([0, turn, 0], [0, 0, 0], ONE)!)).toMatchObject([
    { axis: 2, sign: 1 },
    { axis: 0, sign: 1 },
    { axis: 2, sign: -1 },
    { axis: 0, sign: -1 },
  ]);
});
