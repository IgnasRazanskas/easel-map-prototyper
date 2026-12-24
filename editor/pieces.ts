import type { ComponentData, SceneObject } from './easel';
import { hasShape, isPlainBox, type Shape } from './solids';

/** Marks the objects that are blocks. Their children are its pieces, so games need nothing of this. */
export const BLOCK = 'map-block';
/** Also marks the blocks that are stairs, which are not one box with holes. */
export const STAIRS = 'map-stairs';
/** Marks the piece of a slope. */
export const SLOPE = 'map-slope';

export function rendererOf(components: readonly ComponentData[]): ComponentData | undefined {
  return components.find(({ type }) => type === 'mesh-renderer');
}

/** Whether an object is a box or cylinder of a block, also if it is cut. */
export function isPiece({ tags, components }: SceneObject): boolean {
  return hasShape(tags) || rendererOf(components)?.['mesh'] === 'builtin:cube';
}

/** The collider of a piece, with what the user set except for its form. */
export function colliderOf(shape: Shape, collider: ComponentData): ComponentData {
  if (isPlainBox(shape)) {
    return (collider['shape'] ?? 'box') === 'box' ? collider : withoutSize(collider, {});
  }
  const form =
    shape.cuts.length === 0 ? { shape: 'cylinder', height: 1 } : { shape: 'triangle-mesh' };
  const { enabled = true } = collider;
  return { ...withoutSize(collider, form), ...(enabled ? {} : { enabled }) };
}

export function withoutSize(collider: ComponentData, form: object): ComponentData {
  const kept = ['friction', 'bounciness', 'groups', 'mask', 'trigger'];
  const given = Object.entries(collider).filter(([field]) => kept.includes(field));
  return { type: 'collider', ...form, ...Object.fromEntries(given) };
}
