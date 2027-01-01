import type { MeshInstance, StandardMaterial } from 'playcanvas';
import { GLSL, WGSL } from './shader';

/** The material that new pieces have, below `public/`. Without this package it is plain grey. */
export const PROTOTYPE = 'map-prototyper/Prototype.material.json';
/** The tag of the objects that are blocks. Their children are its pieces. */
export const BLOCK = 'map-block';
/** How it looks. It is a file of the project, because games need it too. */
export const PROTOTYPE_LOOK = 'map-prototyper/Prototype.json';

export interface Look {
  /** Lines around squares on all sides, and thinner ones for each quarter of them. */
  lines: boolean;
  /** How wide and high a square is, in metres. */
  size: number;
  /** On walls, how high the bottom of each square is in the world, in metres. */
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
  material.setParameter('prototype_bottom', 0);
  material.update();
}

/** Makes it a material like any other again. */
export function removeLook(material: StandardMaterial): void {
  material.getShaderChunks('glsl').delete('diffusePS');
  material.getShaderChunks('wgsl').delete('diffusePS');
  material.deleteParameter('prototype_look');
  material.deleteParameter('prototype_bottom');
  material.update();
}

/** As much of an object as scene files and the editor both have. */
export interface PrototypeObject {
  readonly id: string;
  readonly parent?: string | null;
  readonly tags?: readonly string[];
  readonly components: readonly ({ readonly type: string } & Record<string, unknown>)[];
}

/**
 * Has the squares on the sides of each block start at its bottom. The pieces of a block count together,
 * so that squares go on around a door. Anything else with the material counts by itself.
 * @param meshesOf What an object with the material draws, or null if that is not loaded yet.
 * @returns Whether all of them are loaded.
 */
export function startAtBottom(
  objects: readonly PrototypeObject[],
  meshesOf: (id: string) => readonly MeshInstance[] | null,
): boolean {
  const byId = new Map(objects.map((object) => [object.id, object]));
  const blockOf = (object: PrototypeObject): string => {
    for (let at: PrototypeObject | undefined = object; at; at = byId.get(at.parent ?? '')) {
      if (at.tags?.includes(BLOCK)) return at.id;
    }
    return object.id;
  };
  const blocks = new Map<string, MeshInstance[]>();
  let isComplete = true;
  for (const object of objects) {
    const renderer = object.components.find(({ type }) => type === 'mesh-renderer');
    const materials = renderer?.['materials'];
    if (renderer?.['enabled'] === false) continue;
    if (!Array.isArray(materials) || !materials.includes(PROTOTYPE)) continue;
    const meshes = meshesOf(object.id);
    if (!meshes) isComplete = false;
    const block = blockOf(object);
    blocks.set(block, [...(blocks.get(block) ?? []), ...(meshes ?? [])]);
  }
  for (const meshes of blocks.values()) {
    const lowest = Math.min(...meshes.map(({ aabb }) => aabb.center.y - aabb.halfExtents.y));
    // Without tiny errors, as only meshes with the very same value are drawn together.
    const bottom = Math.round(lowest * 1e3) / 1e3 + 0;
    for (const mesh of meshes) mesh.setParameter('prototype_bottom', bottom);
  }
  return isComplete;
}
