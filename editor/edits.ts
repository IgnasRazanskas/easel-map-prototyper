import { boxAround, round } from './boxes';
import { isStepsTag, slopeFrom, stairsFrom } from './climbs';
import type {
  ComponentData,
  Draw,
  Easel,
  NewObject,
  ObjectChange,
  SceneObject,
  Vec3,
} from './easel';
import { sizesOf, withSize, withSolid, type Change, type Form, type Size } from './forms';
import { colliderOf, isPiece, rendererOf, SLOPE, STAIRS } from './pieces';
import { isPlainBox, isShapeTag, linesOf, shapeFrom, tagsOf, type Shape } from './solids';

/** One of the shapes that a block is made of. */
export interface Piece {
  id: string;
  /** In the space of the block. */
  shape: Shape;
  components: ComponentData[];
}

/** What the edits need to know and do about blocks. */
export interface BlockAccess {
  blockOf(id: string): SceneObject | null;
  piecesOf(block: SceneObject): Piece[];
  pieceFrom(shape: Shape, components: readonly ComponentData[]): NewObject;
  meshPathOf(shape: Shape): string;
  writeMeshes(shapes: readonly Shape[]): Promise<void>;
  /** Runs something that writes files, after others that do. Shows its errors. */
  changeBlocks(run: () => Promise<void>): Promise<void>;
}

/** The values of a block that can be changed. Those that its kind does not have are left out. */
export interface Values {
  kind: Form['kind'] | 'mesh' | 'other';
  sizes: Partial<Record<Size, number>>;
  /** How many steps stairs have. */
  steps?: number;
  solid?: boolean;
  /** The path of a material, empty for the default one, or null for different ones. */
  material: string | null;
  /** Null if only some of the pieces have a collider. */
  collision: boolean | null;
}

/** A block as it was when the edit started, and what it has become. */
interface Target {
  id: string;
  form: Form;
  scale: Vec3;
  /** The piece for each shape, or null where there is none now. */
  ids: (string | null)[];
  /** The shapes that the pieces have now. */
  shapes: (Shape | null)[];
  components: ComponentData[][];
}

interface Edit {
  /** Which value it changes. */
  key: Size | 'solid';
  step: { end(): void; cancel(): void };
  targets: Target[];
  /** What some targets only become at the end, because it needs new files. */
  waiting: Map<Target, Change>;
}

const NAMES: Record<Size | 'solid', string> = {
  width: 'Width',
  height: 'Height',
  depth: 'Depth',
  radius: 'Radius',
  length: 'Length',
  stepHeight: 'Step Height',
  stepDepth: 'Step Depth',
  solid: 'Solid Stairs',
};

export interface Edits {
  valuesOf(block: SceneObject): Values;
  /**
   * Changes a value of blocks. All changes until `finish` are one step to undo, and start from what
   * was there before: a door that a wall was too low for is back when the wall is higher again.
   */
  set(ids: readonly string[], key: Size, value: number): void;
  set(ids: readonly string[], key: 'solid', value: boolean): void;
  /** Ends the step. It resolves when all files are written. */
  finish(): Promise<void>;
  readonly isEditing: boolean;
  setMaterial(ids: readonly string[], path: string): void;
  setCollision(ids: readonly string[], isOn: boolean): void;
  /** Draws what is only there at the end of the step. */
  draw(draw: Draw): void;
}

export function createEdits({ scene, assets }: Easel, blocks: BlockAccess): Edits {
  let edit: Edit | null = null;
  /** The end of the last edit, while it writes files. */
  let ending: Promise<void> | null = null;
  /** What was changed meanwhile. */
  let later: { change: () => void; isFinished: boolean } | null = null;

  /** The pieces of a block that it was made with, also that of a slope. */
  const partsOf = (block: SceneObject): SceneObject[] =>
    block.children
      .map((id) => scene.get(id)!)
      .filter((object) => object.tags.includes(SLOPE) || isPiece(object));

  /** How long a metre along each axis of a block is in the world. */
  function scaleOf(id: string): Vec3 {
    const origin = scene.toWorld(id, [0, 0, 0]);
    const axes: Vec3[] = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
    return axes.map((axis) => {
      const end = scene.toWorld(id, axis);
      return round(Math.hypot(...end.map((value, i) => value - origin[i]!)));
    }) as Vec3;
  }

  /** @returns Null for what has no sizes: one mesh, and pieces that were changed by hand. */
  function targetOf(block: SceneObject): Target | null {
    const scale = scaleOf(block.id);
    if (rendererOf(block.components) || scale.some((length) => length === 0)) return null;
    const [slope, ...others] = partsOf(block).filter(({ tags }) => tags.includes(SLOPE));
    if (slope) {
      const plan = slopeFrom(slope.rotation, slope.position, slope.scale);
      if (!plan || others.length > 0) return null;
      const form: Form = { kind: 'slope', slope: plan };
      return { id: block.id, form, scale, ids: [slope.id], shapes: [], components: [] };
    }
    const pieces = blocks.piecesOf(block);
    const isStairs = block.tags.includes(STAIRS);
    const top = ({ shape }: Piece): number => shape.base.box.max[1];
    if (isStairs) pieces.sort((a, b) => top(a) - top(b));
    const shapes = pieces.map(({ shape }) => shape);
    const form = isStairs ? stairsForm(shapes, block.tags) : solidForm(shapes);
    return (
      form && {
        id: block.id,
        form,
        scale,
        ids: pieces.map(({ id }) => id),
        // A copy, because it changes and the form does not.
        shapes: [...shapes],
        components: pieces.map(({ components }) => components),
      }
    );
  }

  function valuesOf(block: SceneObject): Values {
    const target = targetOf(block);
    const parts = partsOf(block);
    const materials = new Set(parts.map(materialOf));
    const colliders = new Set(parts.map(({ components }) => hasCollider(components)));
    const shared = <T>(values: Set<T>): T | null => (values.size === 1 ? [...values][0]! : null);
    return {
      kind: target?.form.kind ?? (rendererOf(block.components) ? 'mesh' : 'other'),
      sizes: target ? sizesOf(target.form, target.scale) : {},
      ...(target?.form.kind === 'stairs'
        ? { solid: target.form.steps.solid, steps: target.shapes.length }
        : {}),
      material: shared(materials),
      collision: shared(colliders),
    };
  }

  function start(ids: readonly string[], key: Size | 'solid'): Edit {
    const targets = ids.flatMap((id) => {
      const block = scene.get(id);
      return (block && targetOf(block)) ?? [];
    });
    return { key, targets, waiting: new Map(), step: scene.beginStep(`Change ${NAMES[key]}`) };
  }

  function set(ids: readonly string[], key: Size | 'solid', value: number | boolean): void {
    if (ending) {
      later = { change: () => set(ids, key, value), isFinished: false };
      return;
    }
    if (edit && edit.key !== key) {
      void finish();
      return set(ids, key, value);
    }
    const current = (edit ??= start(ids, key));
    const now: [Target, Change][] = [];
    for (const target of current.targets) {
      const { form, scale } = target;
      const change =
        typeof value === 'number'
          ? withSize(form, scale, key as Size, value)
          : withSolid(form, value);
      // It keeps the last size that it can have.
      if (!change) continue;
      current.waiting.delete(target);
      if (hasMeshes(change)) now.push([target, change]);
      else current.waiting.set(target, change);
    }
    try {
      apply(now);
    } catch (error) {
      edit = null;
      current.step.cancel();
      throw error;
    }
  }

  function finish(): Promise<void> {
    if (ending) {
      if (later) later.isFinished = true;
      return ending;
    }
    if (!edit) return Promise.resolve();
    const { waiting, step } = edit;
    edit = null;
    if (waiting.size === 0) {
      step.end();
      return Promise.resolve();
    }
    ending = blocks
      .changeBlocks(async () => {
        try {
          const shapes = [...waiting.values()].flatMap((change) => change.shapes ?? []);
          await blocks.writeMeshes(shapes.filter((shape) => shape !== null));
          apply([...waiting]);
        } finally {
          step.end();
        }
      })
      .then(async () => {
        const next = later;
        [ending, later] = [null, null];
        next?.change();
        if (next?.isFinished) await finish();
      });
    return ending;
  }

  /** Whether no new file is needed. They cannot be deleted, so a drag should not write many. */
  function hasMeshes({ shapes = [] }: Change): boolean {
    const own = shapes.filter((shape) => shape !== null && !isPlainBox(shape)) as Shape[];
    if (own.length === 0) return true;
    const paths = new Set(assets.list().map(({ path }) => path));
    return own.every((shape) => paths.has(blocks.meshPathOf(shape)));
  }

  /** Changes the pieces that are there, so that they keep what else the user did to them. */
  function apply(changes: readonly (readonly [Target, Change])[]): void {
    const updates: ObjectChange[] = [];
    const gone: string[] = [];
    const added: { target: Target; from: number; piece: NewObject }[] = [];
    for (const [target, { shapes = [], slope, tag }] of changes) {
      if (!scene.get(target.id) || target.ids.some((id) => id !== null && !scene.get(id))) {
        throw new Error('The blocks were changed meanwhile. Try again.');
      }
      if (slope) updates.push({ id: target.ids[0]!, position: slope.position, scale: slope.size });
      if (tag) {
        const tags = scene.get(target.id)!.tags.filter((other) => !isStepsTag(other));
        updates.push({ id: target.id, tags: [...tags, tag] });
      }
      if (slope) continue;
      const count = Math.max(shapes.length, target.ids.length);
      for (let i = 0; i < count; i++) {
        const [id, shape] = [target.ids[i] ?? null, shapes[i] ?? null];
        const before = target.shapes[i] ?? null;
        target.shapes[i] = shape;
        if (id !== null && shape && before) {
          if (JSON.stringify(shape) !== JSON.stringify(before)) {
            updates.push(changeOf(id, before, shape));
          }
        } else if (id !== null) {
          gone.push(id);
          target.ids[i] = null;
        } else if (shape) {
          const components = target.components[i] ?? target.components.at(-1)!;
          added.push({ target, from: i, piece: blocks.pieceFrom(shape, components) });
        }
      }
    }
    if (updates.length + gone.length + added.length === 0) return;
    scene.step('Change Blocks', () => {
      const selection = scene.selection.map((id) =>
        gone.includes(id) ? blocks.blockOf(id)!.id : id,
      );
      const isSelected = scene.selection.some((id) => gone.includes(id));
      if (updates.length > 0) scene.update(updates);
      if (gone.length > 0) scene.delete(gone);
      for (const { target, from, piece } of added) {
        target.ids[from] = scene.create([piece], target.id)[0]!;
      }
      if (isSelected) scene.select([...new Set(selection)]);
    });
  }

  function changeOf(id: string, before: Shape, shape: Shape): ObjectChange {
    const { tags, components } = scene.get(id)!;
    const { box } = shape.base;
    const position = box.min.map((v, i) => round((v + box.max[i]!) / 2)) as Vec3;
    const scale = box.max.map((v, i) => round(v - box.min[i]!)) as Vec3;
    const mesh = blocks.meshPathOf(shape);
    const collider = components.find(({ type }) => type === 'collider');
    // The form of a collider is only wrong if the piece got or lost its cuts.
    const isOther = collider && (before.cuts.length === 0) !== (shape.cuts.length === 0);
    const changed: ComponentData[] = [
      ...(mesh === blocks.meshPathOf(before) ? [] : [{ type: 'mesh-renderer', mesh }]),
      ...(isOther ? [colliderOf(shape, collider)] : []),
    ];
    return {
      id,
      position,
      scale,
      tags: [...tags.filter((tag) => !isShapeTag(tag)), ...tagsOf(shape)],
      ...(isOther ? { removeComponents: ['collider'] } : {}),
      ...(changed.length > 0 ? { components: changed } : {}),
    };
  }

  const allParts = (ids: readonly string[]): SceneObject[] =>
    ids.flatMap((id) => {
      const block = scene.get(id);
      return block ? partsOf(block) : [];
    });

  function setMaterial(ids: readonly string[], path: string): void {
    const parts = allParts(ids).filter(({ components }) => rendererOf(components));
    const components = [{ type: 'mesh-renderer', materials: [path || null] }];
    scene.step('Change Material', () => scene.update(parts.map(({ id }) => ({ id, components }))));
  }

  function setCollision(ids: readonly string[], isOn: boolean): void {
    const parts = allParts(ids).filter(({ components }) => hasCollider(components) !== isOn);
    scene.step('Change Collision', () =>
      scene.update(
        parts.map(({ id, tags, position, scale }) => {
          if (!isOn) return { id, removeComponents: ['collider'] };
          const shape = shapeFrom(tags, boxAround(position, scale));
          const collider = tags.includes(SLOPE)
            ? { type: 'collider', shape: 'convex-hull' }
            : colliderOf(shape, { type: 'collider' });
          return { id, components: [collider] };
        }),
      ),
    );
  }

  return {
    valuesOf,
    set,
    finish,
    get isEditing() {
      return edit !== null || ending !== null;
    },
    setMaterial,
    setCollision,
    draw: (draw) => {
      for (const [{ id }, { shapes = [] }] of edit?.waiting ?? []) {
        for (const shape of shapes) {
          for (const solid of shape ? [shape.base, ...shape.cuts] : []) {
            for (const [from, to] of linesOf(solid)) {
              draw.line(scene.toWorld(id, from), scene.toWorld(id, to), '#4aa3ff');
            }
          }
        }
      }
    },
  };
}

function stairsForm(shapes: readonly Shape[], tags: readonly string[]): Form | null {
  if (!shapes.every(isPlainBox)) return null;
  const plan = stairsFrom(
    shapes.map(({ base }) => base.box),
    tags,
  );
  return plan && { kind: 'stairs', ...plan };
}

function solidForm(shapes: readonly Shape[]): Form | null {
  const [first, ...others] = shapes;
  if (!first) return null;
  const isCylinder = others.length === 0 && first.base.round !== null;
  return isCylinder ? { kind: 'cylinder', shapes: [first] } : { kind: 'block', shapes };
}

function materialOf({ components }: SceneObject): string {
  const materials = rendererOf(components)?.['materials'] as (string | null)[] | undefined;
  return materials?.[0] ?? '';
}

function hasCollider(components: readonly ComponentData[]): boolean {
  return components.some(({ type }) => type === 'collider');
}
