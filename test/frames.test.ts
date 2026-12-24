import { Quat, Vec3 as Vector } from 'playcanvas';
import { expect, it } from 'vitest';
import type { Vec3 } from '../editor/easel';
import { frameOn, LEVEL } from '../editor/frames';

const close = (a: Vec3, b: Vec3): void =>
  a.forEach((value, i) => expect(value).toBeCloseTo(b[i]!, 3));

it.each<Vec3>([
  [0, 1, 0],
  [0, -1, 0],
  [1, 0, 0],
  [-1, 0, 0],
  [0, 0, 1],
  [0, 0, -1],
  [0.6, 0.8, 0],
  [-0.48, -0.6, 0.64],
])('turns like an object of which Y goes along %s, %s, %s', (...normal) => {
  const frame = frameOn(normal);
  const turn = new Quat().setFromEulerAngles(...frame.rotation);
  close(frame.up, normal);
  close(frame.toWorld([0, 1, 0]), normal);
  const { x, y, z } = turn.transformVector(new Vector(1, 2, 3));
  close(frame.toWorld([1, 2, 3]), [x, y, z]);
  close(frame.fromWorld([x, y, z]), [1, 2, 3]);
  expect(frame.toWorld([1, 0, 0])[1]).toBe(0);
});

it('is not turned by the tiny errors of a normal', () => {
  expect(frameOn([1e-8, 1, -1e-8]).rotation).toEqual([0, 0, 0]);
  expect(frameOn([1, 1e-8, -1e-8]).rotation).toEqual([90, 90, 0]);
  expect(LEVEL.toWorld([1, 2, 3])).toEqual([1, 2, 3]);
});
