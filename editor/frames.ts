import { boundsOf, round, type Box } from './boxes';
import type { Vec3 } from './easel';

/**
 * A space in which a face is level, so that what is made for the ground also works on a wall. It is
 * only turned: its origin is that of the world, so on walls along X and Z both have the same grid.
 */
export interface Frame {
  /** The Euler angles in degrees of an object that stands on the face. */
  rotation: Vec3;
  /** Where its Y goes in the world. */
  up: Vec3;
  toWorld(point: Readonly<Vec3>): Vec3;
  fromWorld(point: Readonly<Vec3>): Vec3;
}

/**
 * The frame of a face. Its X is always level.
 * @param normal Points away from the face, with any length.
 */
export function frameOn([x, y, z]: Readonly<Vec3>): Frame {
  // Normals have tiny errors, which would turn something on level ground.
  const degrees = (angle: number): number => Math.round((angle * 180e3) / Math.PI) / 1e3 + 0;
  const pitch = degrees(Math.atan2(Math.hypot(x, z), y));
  return turnedFrame(pitch, pitch % 180 === 0 ? 0 : degrees(Math.atan2(x, z)));
}

/** @param pitch Around X, and then `yaw` around Y, in degrees. */
function turnedFrame(pitch: number, yaw: number): Frame {
  const [sinP, cosP] = [Math.sin((pitch * Math.PI) / 180), Math.cos((pitch * Math.PI) / 180)];
  const [sinY, cosY] = [Math.sin((yaw * Math.PI) / 180), Math.cos((yaw * Math.PI) / 180)];
  const axes: Vec3[] = [
    [cosY, 0, -sinY],
    [sinP * sinY, cosP, sinP * cosY],
    [cosP * sinY, -sinP, cosP * cosY],
  ];
  // Adding 0 makes a 0 of a -0.
  const each = (value: (i: number) => number): Vec3 =>
    [0, 1, 2].map((i) => round(value(i)) + 0) as Vec3;
  return {
    rotation: [pitch, yaw, 0],
    up: axes[1]!,
    toWorld: (point) => each((i) => axes.reduce((sum, axis, j) => sum + axis[i]! * point[j]!, 0)),
    fromWorld: (point) => each((i) => axes[i]!.reduce((sum, v, j) => sum + v * point[j]!, 0)),
  };
}

/** The frame of the ground, which is the world itself. */
export const LEVEL = frameOn([0, 1, 0]);

/**
 * The same box in a frame of which Y goes up, and that is turned as little as possible. So a block that
 * is dragged on a wall or a ceiling has its height along Y, like one on the ground. What is on a slope
 * stays tilted.
 */
export function upright(box: Box, frame: Frame): { box: Box; frame: Frame } {
  const [pitch, yaw] = frame.rotation;
  if (pitch % 90 !== 0) return { box, frame };
  const turned = turnedFrame(0, round(((yaw % 90) + 90) % 90));
  const [a, b] = [box.min, box.max].map((corner) => turned.fromWorld(frame.toWorld(corner)));
  return {
    box: boundsOf([
      { min: a!, max: a! },
      { min: b!, max: b! },
    ]),
    frame: turned,
  };
}
