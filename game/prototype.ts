import type { StandardMaterial } from 'playcanvas';
import { GLSL, WGSL } from './shader';

/** The material that new pieces have, below `public/`. Without this package it is plain grey. */
export const PROTOTYPE = 'map-prototyper/Prototype.material.json';
/** How it looks. It is a file of the project, because games need it too. */
export const PROTOTYPE_LOOK = 'map-prototyper/Prototype.json';

export interface Look {
  /** Lines on all sides, one for each metre and thinner ones for each quarter of it. */
  lines: boolean;
  /** On walls, how high each of the lines is in the world. */
  numbers: boolean;
  /** How much of the color of an axis is on the sides that point along it, from 0 to 1. */
  colors: number;
}

export const DEFAULT_LOOK: Readonly<Look> = { lines: true, numbers: true, colors: 0.3 };

/** Reads the file of a look. What is missing or wrong in it gets its default. */
export function readLook(data: unknown): Look {
  const { lines, numbers, colors } = (data ?? {}) as Partial<Record<keyof Look, unknown>>;
  return {
    lines: typeof lines === 'boolean' ? lines : DEFAULT_LOOK.lines,
    numbers: typeof numbers === 'boolean' ? numbers : DEFAULT_LOOK.numbers,
    colors:
      typeof colors === 'number' && Number.isFinite(colors)
        ? Math.min(1, Math.max(0, colors))
        : DEFAULT_LOOK.colors,
  };
}

/**
 * Draws the look on a material. It comes from the place in the world and not from the mesh, so all pieces
 * share one material in every size, and can be drawn together.
 */
export function applyLook(material: StandardMaterial, { lines, numbers, colors }: Look): void {
  material.getShaderChunks('glsl').set('diffusePS', GLSL);
  material.getShaderChunks('wgsl').set('diffusePS', WGSL);
  material.setParameter('prototype_look', [Number(lines), Number(numbers), colors, 0]);
  material.update();
}

/** Makes it a material like any other again. */
export function removeLook(material: StandardMaterial): void {
  material.getShaderChunks('glsl').delete('diffusePS');
  material.getShaderChunks('wgsl').delete('diffusePS');
  material.deleteParameter('prototype_look');
  material.update();
}
