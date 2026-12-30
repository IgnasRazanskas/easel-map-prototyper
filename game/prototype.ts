import type { StandardMaterial } from 'playcanvas';
import { GLSL, WGSL } from './shader';

/** The material that new pieces have, below `public/`. Without this package it is plain grey. */
export const PROTOTYPE = 'map-prototyper/Prototype.material.json';
/** How it looks. It is a file of the project, because games need it too. */
export const PROTOTYPE_LOOK = 'map-prototyper/Prototype.json';

export interface Look {
  /** Lines around squares on all sides, and thinner ones for each quarter of them. */
  lines: boolean;
  /** How wide and high a square is, in metres. */
  size: number;
  /** On walls, how high each of the lines is in the world, in metres. */
  numbers: boolean;
  /** How much of the color of an axis is on the sides that point along it, from 0 to 1. */
  colors: number;
}

/** Of a square, in metres. */
export const MIN_SIZE = 0.05;
export const MAX_SIZE = 100;

export const DEFAULT_LOOK: Readonly<Look> = { lines: true, size: 1, numbers: true, colors: 0.3 };

/** Reads the file of a look. What is missing or wrong in it gets its default. */
export function readLook(data: unknown): Look {
  const { lines, size, numbers, colors } = (data ?? {}) as Partial<Record<keyof Look, unknown>>;
  const within = (value: unknown, min: number, max: number, other: number): number =>
    typeof value === 'number' && Number.isFinite(value)
      ? Math.min(max, Math.max(min, value))
      : other;
  return {
    lines: typeof lines === 'boolean' ? lines : DEFAULT_LOOK.lines,
    // The numbers have two decimals at most.
    size: Math.round(within(size, MIN_SIZE, MAX_SIZE, DEFAULT_LOOK.size) * 100) / 100,
    numbers: typeof numbers === 'boolean' ? numbers : DEFAULT_LOOK.numbers,
    colors: within(colors, 0, 1, DEFAULT_LOOK.colors),
  };
}

/**
 * Draws the look on a material. It comes from the place in the world and not from the mesh, so all pieces
 * share one material in every size, and can be drawn together.
 */
export function applyLook(
  material: StandardMaterial,
  { lines, size, numbers, colors }: Look,
): void {
  material.getShaderChunks('glsl').set('diffusePS', GLSL);
  material.getShaderChunks('wgsl').set('diffusePS', WGSL);
  material.setParameter('prototype_look', [Number(lines), Number(numbers), colors, size]);
  material.update();
}

/** Makes it a material like any other again. */
export function removeLook(material: StandardMaterial): void {
  material.getShaderChunks('glsl').delete('diffusePS');
  material.getShaderChunks('wgsl').delete('diffusePS');
  material.deleteParameter('prototype_look');
  material.update();
}
