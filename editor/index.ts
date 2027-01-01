import {
  boundsOf,
  boxAround,
  cellRange,
  centerOf,
  edgesOf,
  lineFrom,
  mainAxis,
  sharedBox,
  sizeOf,
  subtract,
  type Axis,
  type Box,
} from './boxes';
import {
  isStepsTag,
  planClimb,
  slopeBox,
  slopeLines,
  stepsOf,
  stepsTagOf,
  turnOf,
  widthOf,
  type Climb,
  type StepSize,
} from './climbs';
import { circleRange, deeper, holeOf, type Cut } from './cuts';
import { PROTOTYPE } from '../game/prototype';
import type {
  ComponentData,
  Control,
  Draw,
  Easel,
  Hit,
  NewObject,
  ObjectChange,
  SceneObject,
  ToolPointer,
  Vec3,
} from './easel';
import { createEdits, type Piece } from './edits';
import { frameOn, LEVEL, upright, type Frame } from './frames';
import { BLOCK, colliderOf, isPiece, rendererOf, SLOPE, STAIRS, withoutSize } from './pieces';
import { mountProperties } from './properties';
import { addPrototype } from './prototype';
import { addSelectTool, type Line } from './select-tool';
import {
  cutShape,
  isPlainBox,
  linesOf,
  nameOf,
  outsideOfShapes,
  shapeFrom,
  sideOf,
  solidShape,
  tagsOf,
  unitTriangles,
  type Shape,
  type SlotShape,
  type Solid,
} from './solids';
import { isLevel, meshOf, trianglesOf, turnNormal, unitSlope, type Triangle } from './surfaces';

/** The folder in `public/` for the meshes that this package writes. */
const MESHES = 'map-prototyper/';
/** The most that Height can be, in metres. */
const MAX_HEIGHT = 10;
/** The box that the mesh of a slope is in. */
const UNIT: Box = { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] };
const BLUE = '#4aa3ff';
const RED = '#ff5a4a';

const BLOCK_ICON =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linejoin="round"><path d="M8 1.5 14 5v6l-6 3.5L2 11V5zM2 5l6 3.5L14 5M8 8.5v6"/></svg>';
const CUT_ICON =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linejoin="round"><path d="M1.5 2.5h13v11h-13z"/><path d="M6 13.5v-7h4v7" stroke-dasharray="2 1.2"/></svg>';
const CYLINDER_ICON =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linejoin="round"><ellipse cx="8" cy="3.75" rx="5" ry="2.25"/><path d="M3 3.75v8.5c0 1.25 2.2 2.25 5 2.25s5-1 5-2.25v-8.5"/></svg>';
const ROUND_CUT_ICON =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linejoin="round"><path d="M1.5 2.5h13v11h-13z"/><circle cx="8" cy="8" r="3.25" stroke-dasharray="2 1.2"/></svg>';
const STAIRS_ICON =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linejoin="round"><path d="M1.5 13.5h13v-11h-3.25v2.75H8V8H4.75v2.75H1.5z"/></svg>';
const SLOPE_ICON =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linejoin="round"><path d="M1.5 13.5h13v-10z"/></svg>';

/** A cut that is dragged, and where. */
interface DraggedCut extends Cut {
  block: string;
  /** A point on the side and where the hole comes from, in the world. */
  point: Vec3;
  normal: Vec3;
}

export function activate(easel: Easel): void {
  const { scene, sceneView, storage, ui } = easel;
  const settings = {
    grid: 0.5,
    height: 3,
    /** Of a cutout, or 0 to go through. */
    depth: 0,
    /** The path of a material, or empty for the default one. */
    material: PROTOTYPE,
    /** False in what was saved before there was a prototype material, when `material` was empty. */
    knowsPrototype: false,
    collision: true,
    /** Whether blocks and cylinders point away from the face that they are dragged on, and not always up. */
    followFaces: true,
    /** Of stairs and slopes that are dragged straight, from side to side. */
    width: 2,
    stepHeight: 0.2,
    stepDepth: 0.3,
    /** Whether stairs go down to the lower surface. */
    solid: true,
    ...storage.get('settings', {}),
  };
  if (!settings.knowsPrototype) {
    settings.material ||= PROTOTYPE;
    settings.knowsPrototype = true;
  }
  const change = (changes: Partial<typeof settings>): void => {
    Object.assign(settings, changes);
    storage.set('settings', settings);
  };

  // --- Blocks in the scene ------------------------------------------------------------------------

  /** The block that an object is, or is a piece of. */
  function blockOf(id: string): SceneObject | null {
    const object = scene.get(id);
    if (!object || object.tags.includes(BLOCK)) return object;
    const parent = object.parent === null ? null : scene.get(object.parent);
    return parent?.tags.includes(BLOCK) ? parent : null;
  }

  function piecesOf(block: SceneObject): Piece[] {
    return block.children.flatMap((id) => {
      const piece = scene.get(id)!;
      if (!isPiece(piece) || piece.rotation.some((angle) => angle !== 0)) return [];
      const shape = shapeFrom(piece.tags, boxAround(piece.position, piece.scale));
      return [{ id, shape, components: [...piece.components] }];
    });
  }

  /** @param components Of the piece that this one comes from. */
  function pieceFrom(shape: Shape, components: readonly ComponentData[]): NewObject {
    const { box } = shape.base;
    return {
      name: 'Piece',
      tags: tagsOf(shape),
      position: centerOf(box),
      scale: sizeOf(box),
      components: components.map((component) => {
        if (component.type === 'mesh-renderer') return { ...component, mesh: meshPathOf(shape) };
        return component.type === 'collider' ? colliderOf(shape, component) : component;
      }),
    };
  }

  /** The mesh of a piece, which has it in its own size. */
  function meshPathOf(shape: Shape): string {
    return isPlainBox(shape) ? 'builtin:cube' : `${MESHES}${nameOf(shape)}.mesh.glb`;
  }

  /**
   * Writes the meshes of shapes that are not there yet. All at once: Easel looks at the whole project
   * again after it wrote files, and a cut through many holes needs many.
   */
  async function writeMeshes(shapes: readonly Shape[]): Promise<void> {
    const missing = new Map(
      shapes.filter((shape) => !isPlainBox(shape)).map((shape) => [meshPathOf(shape), shape]),
    );
    for (const { path } of easel.assets.list()) missing.delete(path);
    await Promise.all(
      [...missing].map(([path, shape]) =>
        easel.assets.writeMesh(path, meshOf(unitTriangles(shape), 0.5).mesh),
      ),
    );
  }

  function selectedBlocks(): SceneObject[] {
    const blocks = scene.selection.map(blockOf).filter((block) => block !== null);
    return [...new Map(blocks.map((block) => [block.id, block])).values()];
  }

  function allBlocks(): SceneObject[] {
    return scene.objects().filter(({ tags }) => tags.includes(BLOCK));
  }

  /** The lines around a block without its holes, in the world. */
  function outlineOf(block: SceneObject): Line[] {
    const inWorld = (id: string, lines: Line[]): Line[] =>
      lines.map(([a, b]) => [scene.toWorld(id, a), scene.toWorld(id, b)]);
    const solids = piecesOf(block).map(({ shape }) => shape.base);
    const boxes = solids.filter(({ round }) => round === null).map(({ box }) => box);
    const slopes = block.children.filter((id) => scene.get(id)!.tags.includes(SLOPE));
    const entity = rendererOf(block.components) ? sceneView.entityOf(block.id) : null;
    const corners = entity ? trianglesOf(entity).flatMap(({ points }) => points) : [];
    return [
      ...inWorld(block.id, boxes.length > 0 ? edgesOf(boundsOf(boxes)) : []),
      ...solids.filter(({ round }) => round !== null).flatMap((s) => inWorld(block.id, linesOf(s))),
      ...slopes.flatMap((id) => inWorld(id, slopeLines(UNIT, { axis: 2, sign: 1 }))),
      ...(corners.length > 0 ? edgesOf(boundsAround(corners)) : []),
    ];
  }

  /** Writes the material for pieces, if it is the one of this package and not there yet. */
  async function prepareMaterial(path = settings.material): Promise<void> {
    if (path === PROTOTYPE) await prototype.prepare();
  }

  /** The components of a new piece. */
  function newComponents(mesh: string, collider: object): ComponentData[] {
    const materials = settings.material ? { materials: [settings.material] } : {};
    return [
      { type: 'mesh-renderer', mesh, ...materials },
      ...(settings.collision ? [{ type: 'collider', ...collider }] : []),
    ];
  }

  /** Selects blocks that were just made. They never move, so the game can draw them together. */
  function finishBlocks(ids: string[]): void {
    ids.forEach(makeStatic);
    scene.select(ids);
  }

  function isStatic(object: SceneObject): boolean {
    return 'static' in object && object.static === true;
  }

  /** Does nothing in an Easel from before objects could be static, which refuses the field. */
  function makeStatic(id: string): void {
    const change: ObjectChange & { static: boolean } = { id, static: true };
    if ('static' in scene.get(id)!) scene.update([change]);
  }

  /** @param solids In the frame, which the block is turned like. */
  async function addBlock(
    name: string,
    solids: Solid[],
    { tags = [], frame = LEVEL }: { tags?: string[]; frame?: Frame } = {},
  ): Promise<void> {
    const { min, max } = boundsOf(solids.map(({ box }) => box));
    const foot: Vec3 = [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2];
    const shapes = solids.map(({ box, round }) =>
      solidShape({ min: minus(box.min, foot), max: minus(box.max, foot) }, round),
    );
    const components = newComponents('builtin:cube', {});
    await Promise.all([writeMeshes(shapes), prepareMaterial()]);
    const children = shapes.map((shape) => pieceFrom(shape, components));
    const { rotation } = frame;
    const position = frame.toWorld(foot);
    scene.step(`Add ${name}`, () => {
      finishBlocks(scene.create([{ name, tags: [BLOCK, ...tags], position, rotation, children }]));
    });
  }

  /** @param box In the world. */
  async function addSlope(climb: Climb, box: Box): Promise<void> {
    // One mesh for all slopes, which have it in different sizes.
    const mesh = `${MESHES}Slope Piece.mesh.glb`;
    if (!easel.assets.list().some(({ path }) => path === mesh)) {
      await easel.assets.writeMesh(mesh, meshOf(unitSlope()).mesh);
    }
    await prepareMaterial();
    const [x, , z] = centerOf(box);
    const [width, height, depth] = sizeOf(box);
    const piece: NewObject = {
      name: 'Piece',
      tags: [SLOPE],
      position: [0, height / 2, 0],
      rotation: [0, turnOf(climb), 0],
      scale: climb.axis === 0 ? [depth, height, width] : [width, height, depth],
      components: newComponents(mesh, { shape: 'convex-hull' }),
    };
    scene.step('Add Slope', () => {
      const position: Vec3 = [x, box.min[1], z];
      finishBlocks(scene.create([{ name: 'Slope', tags: [BLOCK], position, children: [piece] }]));
    });
  }

  /** The last change that had to write files. Those that come after it wait for it. */
  let lastChange = Promise.resolve();
  function changeBlocks(run: () => Promise<void>): Promise<void> {
    lastChange = lastChange.then(run).catch(tell);
    return lastChange;
  }

  /** @param hole In the space of the block. */
  async function cutOut(id: string, hole: Solid): Promise<void> {
    const block = scene.get(id);
    if (!block) return;
    const pieces = piecesOf(block);
    const changed = pieces.flatMap((piece) => {
      const parts = partsAround(piece.shape, hole);
      return parts.length === 1 && parts[0] === piece.shape ? [] : [{ ...piece, parts }];
    });
    if (changed.length === 0) return;
    await writeMeshes(changed.flatMap(({ parts }) => parts));
    checkStillThere([id, ...changed.map((piece) => piece.id)]);
    const rest = changed.flatMap(({ parts, components }) =>
      parts.map((part) => pieceFrom(part, components)),
    );
    scene.step('Cut Out', () => {
      if (rest.length === 0 && changed.length === pieces.length) return scene.delete([id]);
      scene.delete(changed.map((piece) => piece.id));
      if (rest.length > 0) scene.create(rest, id);
      scene.select([id]);
    });
  }

  /**
   * What is left of a shape around a hole. Boxes are split, so that only the piece with a round hole
   * needs a mesh, which is the same for all sizes.
   */
  function partsAround(shape: Shape, hole: Solid): Shape[] {
    if (!isPlainBox(shape)) return [cutShape(shape, hole) ?? []].flat();
    const { box } = shape.base;
    const around = subtract(box, hole.box);
    if (around.length === 1 && around[0] === box) return [shape];
    const boxes = around.map((part) => solidShape(part));
    if (hole.round === null) return boxes;
    const core = solidShape(sharedBox(box, hole.box));
    const cut = cutShape(core, hole);
    if (cut === core) return [shape];
    return cut ? [...boxes, cut] : boxes;
  }

  /** Files are written while the user can go on, and also undo. */
  function checkStillThere(ids: string[]): void {
    if (!ids.every((id) => scene.get(id))) {
      throw new Error('The blocks were changed meanwhile. Try again.');
    }
  }

  /** Whether a block is one box or cylinder with holes. */
  function isCut(block: SceneObject): boolean {
    if (block.tags.includes(STAIRS)) return false;
    const shapes = piecesOf(block).map(({ shape }) => shape);
    const boxes = shapes.filter(({ base }) => base.round === null);
    return boxes.length > 1 || shapes.some(({ cuts }) => cuts.length > 0);
  }

  /** Makes blocks whole again: boxes from end to end of what is left of them. */
  async function fill(blocks: SceneObject[]): Promise<void> {
    const filled = blocks.filter(isCut).map(({ id }) => {
      const pieces = piecesOf(scene.get(id)!);
      const boxes = pieces.filter(({ shape }) => shape.base.round === null);
      const whole = pieces
        .filter((piece) => !boxes.includes(piece))
        .map(({ shape: { base }, components }) => ({ shape: { base, cuts: [] }, components }));
      if (boxes.length > 0) {
        const bounds = boundsOf(boxes.map(({ shape }) => shape.base.box));
        whole.push({
          shape: { base: { box: bounds, round: null }, cuts: [] },
          components: boxes[0]!.components,
        });
      }
      return { id, pieces: pieces.map((piece) => piece.id), whole };
    });
    await writeMeshes(filled.flatMap(({ whole }) => whole.map(({ shape }) => shape)));
    checkStillThere(filled.flatMap(({ id, pieces }) => [id, ...pieces]));
    scene.step('Fill Cutouts', () => {
      for (const { id, pieces, whole } of filled) {
        scene.delete(pieces);
        scene.create(
          whole.map(({ shape, components }) => pieceFrom(shape, components)),
          id,
        );
      }
      scene.select(blocks.map(({ id }) => id));
    });
  }

  function fillSelected(): Promise<void> {
    return changeBlocks(() => fill(selectedBlocks()));
  }

  // --- One mesh -----------------------------------------------------------------------------------

  /** The selected blocks and those inside other selected objects, and which object gets the mesh. */
  function blocksToCombine(): { target: SceneObject; blocks: SceneObject[] } | null {
    const blocksIn = (id: string): SceneObject[] => {
      const block = blockOf(id);
      return block ? [block] : (scene.get(id)?.children.flatMap(blocksIn) ?? []);
    };
    const all = scene.selection.flatMap(blocksIn);
    const blocks = [...new Map(all.map((block) => [block.id, block])).values()];
    const last = blocks.at(-1);
    if (!last) return null;
    if (blocks.length === 1 && partsOf(last).every(({ id }) => id === last.id)) return null;
    const [only, ...others] = scene.selection.map((id) => scene.get(id)!);
    // An empty object around blocks is their parent, so it becomes what they are together.
    const isGroup = others.length === 0 && !blockOf(only!.id) && only!.components.length === 0;
    return { target: isGroup ? only! : last, blocks };
  }

  /** The objects that draw a block: its pieces, or itself after it was combined. */
  function partsOf(block: SceneObject): SceneObject[] {
    const pieces = block.children
      .map((id) => scene.get(id)!)
      .filter((object) => object.tags.includes(SLOPE) || isPiece(object));
    return [block, ...pieces].filter(({ enabled, components }) => {
      const renderer = rendererOf(components);
      return enabled && renderer !== undefined && renderer['enabled'] !== false;
    });
  }

  async function combine(): Promise<void> {
    const chosen = blocksToCombine();
    if (!chosen) return;
    const { target, blocks } = chosen;
    const parts = blocks.flatMap(partsOf);
    const materials: (string | null)[] = [];
    const slotOf = ({ components }: { components: readonly ComponentData[] }, slot = 0): number => {
      const list = rendererOf(components)?.['materials'] as (string | null)[] | undefined;
      const material = list?.[slot] ?? null;
      if (!materials.includes(material)) materials.push(material);
      return materials.indexOf(material);
    };

    // All pieces that are in line with the target become one shape. Others only within their block.
    const shapes: SlotShape[] = [];
    const triangles: Triangle[] = [];
    for (const block of blocks) {
      const shown = partsOf(block);
      const pieces = piecesOf(block).filter(({ id }) => shown.some((part) => part.id === id));
      const own = pieces.map((piece) => ({ shape: piece.shape, slot: slotOf(piece) }));
      const move = mapping((point) => scene.toLocal(target.id, scene.toWorld(block.id, point)));
      if (move.isInLine) {
        shapes.push(...own.map(({ shape, slot }) => ({ shape: move.shape(shape), slot })));
      } else {
        triangles.push(...outsideOfShapes(own).map((triangle) => move.triangle(triangle)));
      }
      for (const part of shown.filter(({ id }) => !pieces.some((piece) => piece.id === id))) {
        const entity = sceneView.entityOf(part.id);
        const drawn = entity ? trianglesOf(entity) : [];
        if (drawn.length === 0) throw new Error(`${part.name} is not loaded yet. Try again.`);
        const toTarget = mapping((point) => scene.toLocal(target.id, point));
        triangles.push(
          ...drawn.map((triangle) =>
            toTarget.triangle({ ...triangle, slot: slotOf(part, triangle.slot) }),
          ),
        );
      }
    }
    const { mesh, slots } = meshOf([...outsideOfShapes(shapes), ...triangles]);
    const path = newMeshPath(target.name);
    await easel.assets.writeMesh(path, mesh);
    checkStillThere([target, ...parts].map(({ id }) => id));

    const all = parts.flatMap(({ components }) => components);
    const collider = all.find(({ type }) => type === 'collider');
    const components: ComponentData[] = [
      { ...rendererOf(all)!, mesh: path, materials: slots.map((slot) => materials[slot]!) },
      ...(collider ? [withoutSize(collider, { shape: 'triangle-mesh' })] : []),
    ];
    scene.step('Combine into One Mesh', () => {
      const isBlock = (id: string): boolean => blocks.some((block) => block.id === id);
      scene.delete(parts.map(({ id }) => id).filter((id) => !isBlock(id)));
      for (const { id, tags } of blocks.filter((block) => block.id !== target.id)) {
        // What else the user put in a block stays where it is.
        const rest = scene.get(id)!;
        if (rest.children.length === 0) scene.delete([id]);
        else {
          const removeComponents = rest.components
            .map(({ type }) => type)
            .filter((type) => type === 'mesh-renderer' || type === 'collider');
          scene.update([{ id, tags: tags.filter((tag) => tag !== BLOCK), removeComponents }]);
        }
      }
      const tags = [...new Set([...target.tags, BLOCK])].filter(
        (tag) => tag !== STAIRS && !isStepsTag(tag),
      );
      scene.update([{ id: target.id, tags, components }]);
      // An empty object that they were in did not have to be, though all in it were.
      if (parts.every(isStatic)) makeStatic(target.id);
      scene.select([target.id]);
    });
    easel.notify(`Combined into ${path}`);
  }

  /** Never one that was used, because undo brings back scenes but not files. */
  function newMeshPath(name: string): string {
    const base = MESHES + (name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'Block');
    const taken = new Set(easel.assets.list().map(({ path }) => path.toLowerCase()));
    for (let i = 1; ; i++) {
      const path = `${base}${i === 1 ? '' : ` ${i}`}.mesh.glb`;
      if (!taken.has(path.toLowerCase())) return path;
    }
  }

  // --- Tools --------------------------------------------------------------------------------------

  /** The Height and the Depth in the sidebar, which the wheel changes too. */
  let heightField: Control<number> | null = null;
  let depthField: Control<number> | null = null;
  /** What the wheel turned that was not a whole step yet. */
  let turned = 0;
  /** Touchpads give parts of a step, which add up. */
  const wholeSteps = (steps: number): number => {
    turned += steps;
    const whole = Math.trunc(turned);
    turned -= whole;
    return whole;
  };

  /** A tool that is dragged on a floor, and adds something with the Height on it. */
  function addFloorTool(tool: {
    id: string;
    title: string;
    icon: `<svg${string}`;
    shortcut: string;
    hint: string;
    round: Axis | null;
    /** From where to where it goes on X and Z, if it is dragged between two places. */
    rangeOf(start: Vec3, end: Vec3): readonly [[number, number], [number, number]];
    sizeText(size: Vec3): string;
  }): void {
    /** Where the drag started and is now in the frame of the floor, or the place under the mouse. */
    let floor: { frame: Frame; start: Vec3; end: Vec3; isDragged: boolean } | null = null;
    const place = (pointer: ToolPointer, isDragged: boolean): void => {
      const under = floorUnder(pointer, settings.followFaces);
      floor = under && { ...under, end: under.start, isDragged };
    };
    const newSolid = (
      { frame, start, end }: { frame: Frame; start: Vec3; end: Vec3 },
      height: number,
    ): { solid: Solid; frame: Frame } => {
      const { round } = tool;
      const [[minX, maxX], [minZ, maxZ]] = tool.rangeOf(start, end);
      const box: Box = { min: [minX, start[1], minZ], max: [maxX, start[1] + height, maxZ] };
      // The axis of a cylinder has to stay along Y.
      const placed = round === null ? upright(box, frame) : { box, frame };
      return { solid: { box: placed.box, round }, frame: placed.frame };
    };
    sceneView.addTool({
      ...tool,
      pointerDown: (pointer) => {
        place(pointer, true);
        turned = 0;
      },
      wheel: (steps) => {
        if (!floor?.isDragged) return false;
        const lines = wholeSteps(steps);
        if (lines === 0) return true;
        const { grid } = settings;
        const height = Math.max(grid, lineFrom(settings.height, lines, grid));
        change({ height: Math.min(MAX_HEIGHT, height) });
        if (heightField) heightField.value = settings.height;
        return true;
      },
      pointerMove: (pointer) => {
        if (!pointer.isDown) return place(pointer, false);
        const end = floor && pointer.onPlane(floor.frame.toWorld(floor.start), floor.frame.up);
        if (floor && end) floor.end = floor.frame.fromWorld(end);
      },
      pointerUp: () => {
        if (!floor) return;
        const { solid, frame } = newSolid(floor, settings.height);
        floor = null;
        addBlock(tool.title, [solid], { frame }).catch(tell);
      },
      cancel: () => (floor = null),
      deactivate: () => (floor = null),
      draw: (draw) => {
        if (!floor) return;
        const { isDragged } = floor;
        const { solid, frame } = newSolid(floor, isDragged ? settings.height : 0);
        for (const [from, to] of linesOf(solid)) {
          draw.line(frame.toWorld(from), frame.toWorld(to), BLUE);
        }
        if (isDragged) {
          draw.label(frame.toWorld(solid.box.max), tool.sizeText(sizeOf(solid.box)));
        }
      },
    });
  }

  addSelectTool(easel, { blockOf, allBlocks, outlineOf });

  addFloorTool({
    id: 'block',
    title: 'Block',
    icon: BLOCK_ICON,
    shortcut: 'B',
    hint: 'Drag on the ground or on any side of something to add a block, and turn the wheel meanwhile to change its height. Esc stops.',
    round: null,
    rangeOf: (start, end) => [
      cellRange(start[0], end[0], settings.grid),
      cellRange(start[2], end[2], settings.grid),
    ],
    sizeText: (size) => size.join(' × '),
  });

  addFloorTool({
    id: 'cylinder',
    title: 'Cylinder',
    icon: CYLINDER_ICON,
    shortcut: 'C',
    hint: 'Drag from the middle to the edge, on the ground or on a side of something, to add a cylinder, and turn the wheel meanwhile to change its height. Esc stops.',
    round: 1,
    rangeOf: (start, end) => circleRange(start, end, [0, 2], settings.grid),
    sizeText: ([width, height]) => `⌀ ${width} × ${height}`,
  });

  /**
   * Where a block would stand: on the ground, or on what is under the mouse.
   * @param canTurn Whether it can stand on every face, and not only on level ones.
   * @returns The place in the frame of what it stands on.
   */
  function floorUnder(
    pointer: ToolPointer,
    canTurn: boolean,
  ): { frame: Frame; start: Vec3 } | null {
    const hit = pointer.hit();
    if (hit && canTurn) {
      const frame = frameOn(normalOf(hit));
      return { frame, start: frame.fromWorld(hit.point) };
    }
    const start = hit && hit.normal[1] > 0.99 ? hit.point : pointer.onGround();
    return start && { frame: LEVEL, start };
  }

  /**
   * Where a face points. Round sides are made of flat faces, of which none goes along an axis. Those
   * next to an axis count as if they did, so that pipes meet at right angles.
   */
  function normalOf({ id, point, normal }: Hit): Vec3 {
    const block = blockOf(id);
    if (!block || !piecesOf(block).some((piece) => piece.id === id)) return normal;
    const nearest = nearestAxis(block.id, point, normal);
    return nearest.isClose ? nearest.normal : normal;
  }

  /** The axis of a block that is the nearest to the normal of a face. */
  function nearestAxis(block: string, point: Vec3, normal: Vec3) {
    const start = scene.toLocal(block, point);
    const direction = minus(scene.toLocal(block, plus(point, normal)), start);
    const axis = mainAxis(direction);
    const isAtMax = direction[axis] > 0;
    const ahead: Vec3 = [...start];
    ahead[axis] += isAtMax ? 1 : -1;
    return {
      /** The point in the space of the block. */
      start,
      axis,
      isAtMax,
      /** The direction of the axis in the world, away from the face. */
      normal: minus(scene.toWorld(block, ahead), scene.toWorld(block, start)),
      /** Whether the face points less than about 8° away from it. */
      isClose: Math.abs(direction[axis]) > 0.99 * Math.hypot(...direction),
    };
  }

  /** A tool that is dragged from one surface to a higher or lower one. */
  function addClimbTool(tool: {
    id: string;
    title: string;
    icon: `<svg${string}`;
    shortcut: string;
    hint: string;
    /** Draws what it would add. @returns What to write next to it. */
    preview(draw: Draw, climb: Climb): string;
    add(climb: Climb): void;
  }): void {
    let start: Vec3 | null = null;
    let end: Vec3 | null = null;
    let isDragged = false;
    let climb: Climb | null = null;
    /** The level surfaces of the scene, read once for each drag. */
    let levels: Triangle[] = [];
    const stop = (): void => {
      [start, end, climb, isDragged, levels] = [null, null, null, false, []];
    };
    sceneView.addTool({
      ...tool,
      pointerDown: (pointer) => {
        stop();
        start = surfaceUnder(pointer);
        isDragged = start !== null;
        if (start) levels = levelSurfaces();
      },
      pointerMove: (pointer) => {
        if (!pointer.isDown) {
          start = surfaceUnder(pointer);
        } else if (start) {
          end = surfaceUnder(pointer);
          climb = end && planClimb(start, end, levels, settings);
        }
      },
      pointerUp: () => {
        const plan = climb;
        stop();
        if (plan) tool.add(plan);
      },
      cancel: stop,
      deactivate: stop,
      draw: (draw) => {
        if (!start) return;
        drawPoint(draw, start);
        if (!isDragged) return;
        if (end) {
          drawPoint(draw, end);
          draw.line(start, end, BLUE);
        }
        draw.label(
          end ?? start,
          climb ? tool.preview(draw, climb) : 'Drag to a higher or lower surface',
        );
      },
    });
  }

  function drawPoint(draw: Draw, [x, y, z]: Vec3): void {
    draw.box([x - 0.1, y, z - 0.1], [x + 0.1, y, z + 0.1], BLUE);
  }

  /** The place under the mouse where something can stand. Null on the side of something. */
  function surfaceUnder(pointer: ToolPointer): Vec3 | null {
    const hit = pointer.hit();
    if (!hit) return pointer.onGround();
    return hit.normal[1] > 0.99 ? hit.point : null;
  }

  function levelSurfaces(): Triangle[] {
    return scene.objects().flatMap(({ id, components }) => {
      const entity = rendererOf(components) ? sceneView.entityOf(id) : null;
      return entity ? trianglesOf(entity).filter(isLevel) : [];
    });
  }

  addClimbTool({
    id: 'stairs',
    title: 'Stairs',
    icon: STAIRS_ICON,
    shortcut: 'T',
    hint: 'Drag from one surface to a higher or lower one to add stairs, diagonally to set their width. Esc stops.',
    preview: (draw, climb) => {
      const steps = newSteps(climb);
      let bottom = climb.low;
      for (const { min, max } of steps) {
        draw.box([min[0], bottom, min[2]], max, BLUE);
        bottom = max[1];
      }
      const { min, max } = boundsOf(steps);
      if (settings.solid) draw.box(min, [max[0], min[1], max[2]], BLUE);
      const height = Math.round(((climb.high - climb.low) / steps.length) * 1000) / 1000;
      return `${steps.length} steps, ${height} × ${settings.stepDepth}, ${widthOf(climb)} wide`;
    },
    add: (climb) => {
      const steps = newSteps(climb).map((box): Solid => ({ box, round: null }));
      const tags = [STAIRS, stepsTagOf(climb, stepSize())];
      addBlock('Stairs', steps, { tags }).catch(tell);
    },
  });

  function newSteps(climb: Climb): Box[] {
    return stepsOf(climb, stepSize());
  }

  function stepSize(): StepSize {
    const { stepHeight, stepDepth, solid } = settings;
    return { height: stepHeight, depth: stepDepth, solid };
  }

  addClimbTool({
    id: 'slope',
    title: 'Slope',
    icon: SLOPE_ICON,
    shortcut: 'Shift+T',
    hint: 'Drag from one surface to a higher or lower one to add a slope, diagonally to set its width. Esc stops.',
    preview: (draw, climb) => {
      const box = slopeBox(climb);
      if (!box) return 'Start in front of the higher surface';
      for (const [from, to] of slopeLines(box, climb)) draw.line(from, to, BLUE);
      const length = Math.abs(climb.to - climb.from);
      const angle = (Math.atan2(climb.high - climb.low, length) * 180) / Math.PI;
      return `${widthOf(climb)} wide, ${Math.round(angle)}°`;
    },
    add: (climb) => {
      const box = slopeBox(climb);
      if (box) addSlope(climb, box).catch(tell);
    },
  });

  function tell(error: unknown): void {
    easel.notify(error instanceof Error ? error.message : String(error));
  }

  function addCutTool(tool: {
    id: string;
    title: string;
    icon: `<svg${string}`;
    shortcut: string;
    hint: string;
    isRound: boolean;
  }): void {
    let cut: DraggedCut | null = null;
    /** Whether it is dragged, and not only under the mouse. */
    let isCutting = false;
    const stop = (): void => {
      [cut, isCutting] = [null, false];
    };
    const place = (pointer: ToolPointer): void => {
      const side = sideUnder(pointer);
      cut = side && { ...side, isRound: tool.isRound };
    };
    const holeOfCut = (): Solid | null => {
      const box = cut && holeOf(cut, settings.grid, settings.depth);
      return cut && box && { box, round: tool.isRound ? cut.axis : null };
    };
    sceneView.addTool({
      ...tool,
      pointerDown: (pointer) => {
        place(pointer);
        isCutting = cut !== null;
        turned = 0;
      },
      wheel: (steps) => {
        if (!cut || !isCutting) return false;
        const whole = wholeSteps(steps);
        if (whole === 0) return true;
        change({ depth: deeper(cut, settings.grid, settings.depth, whole) });
        if (depthField) depthField.value = settings.depth;
        return true;
      },
      pointerMove: (pointer) => {
        if (!pointer.isDown) return place(pointer);
        const end = cut && pointer.onPlane(cut.point, cut.normal);
        if (cut && end) cut.end = scene.toLocal(cut.block, end);
      },
      pointerUp: () => {
        const [block, hole] = [cut?.block, holeOfCut()];
        stop();
        if (block && hole) void changeBlocks(() => cutOut(block, hole));
      },
      cancel: stop,
      deactivate: stop,
      draw: (draw) => {
        const hole = holeOfCut();
        if (cut && hole) drawHole(draw, cut.block, hole);
      },
    });
  }

  addCutTool({
    id: 'cut',
    title: 'Cut Out',
    icon: CUT_ICON,
    shortcut: 'Shift+B',
    hint: 'Drag on the side of a block or cylinder to cut a door, a window or a hole, and turn the wheel meanwhile to change its depth. Esc stops.',
    isRound: false,
  });

  addCutTool({
    id: 'round-cut',
    title: 'Round Cut Out',
    icon: ROUND_CUT_ICON,
    shortcut: 'Shift+C',
    hint: 'Drag from the middle to the edge of a round hole, on the side of a block or cylinder, and turn the wheel meanwhile to change its depth. Esc stops.',
    isRound: true,
  });

  function sideUnder(pointer: ToolPointer): DraggedCut | null {
    const hit = pointer.hit({ filter: (id) => blockOf(id)?.children.includes(id) ?? false });
    const block = hit && blockOf(hit.id);
    const pieces = block ? piecesOf(block) : [];
    const piece = pieces.find(({ id }) => id === hit?.id);
    if (!hit || !block || !piece) return null;
    const { point } = hit;
    // On a round side, the hole goes along the nearest axis and not to the middle.
    const { start, axis, isAtMax, normal } = nearestAxis(block.id, point, hit.normal);
    return {
      block: block.id,
      boxes: pieces.map(({ shape }) => shape.base.box),
      ...sideOf(piece.shape, start, axis, isAtMax),
      point,
      normal,
      start,
      end: start,
    };
  }

  function drawHole(draw: Draw, block: string, hole: Solid): void {
    for (const [from, to] of linesOf(hole)) {
      draw.line(scene.toWorld(block, from), scene.toWorld(block, to), RED);
    }
    const size = sizeOf(hole.box);
    const text =
      hole.round === null
        ? size.join(' × ')
        : `⌀ ${size[(hole.round + 1) % 3]} × ${size[hole.round]}`;
    draw.label(scene.toWorld(block, hole.box.max), text);
  }

  // --- Sidebar, Inspector and menu ----------------------------------------------------------------

  sceneView.addSection({
    id: 'blocks',
    title: 'Blocks',
    mount: (element) => {
      const material = materialButton(settings.material, (path) => change({ material: path }));
      const height = ui.number('Height', {
        value: settings.height,
        min: 0.1,
        max: MAX_HEIGHT,
        step: 0.1,
        slider: true,
        tip: 'Of new blocks and cylinders, in metres. The wheel changes it while you drag one.',
        onChange: (value) => change({ height: value }),
      });
      heightField = height;
      element.append(
        ui.number('Grid', {
          value: settings.grid,
          min: 0.05,
          max: 10,
          step: 0.05,
          tip: 'The size of a cell, in metres',
          onChange: (grid) => change({ grid }),
        }).element,
        height.element,
        ui.row('Material', material),
        ui.checkbox('Collision', {
          value: settings.collision,
          tip: 'Gives new blocks, cylinders, stairs and slopes colliders',
          onChange: (collision) => change({ collision }),
        }).element,
        ui.checkbox('Follow Faces', {
          value: settings.followFaces,
          tip: 'New blocks and cylinders stick out of the face under the mouse, so on a wall they go sideways. Otherwise they only stand on the ground and on level faces.',
          onChange: (followFaces) => change({ followFaces }),
        }).element,
      );
    },
  });

  /** @param value The path of a material, empty for the default one, or null for different ones. */
  function materialButton(value: string | null, choose: (path: string) => void): HTMLElement {
    const nameOfMaterial = (path: string): string =>
      path.split('/').at(-1)!.replace('.material.json', '') || 'Default';
    const button = ui.button(value === null ? '—' : nameOfMaterial(value), () => {
      const { left, bottom } = button.getBoundingClientRect();
      const take = (path: string) => () => {
        prepareMaterial(path)
          .then(() => {
            button.textContent = nameOfMaterial(path);
            choose(path);
          })
          .catch(tell);
      };
      const paths = easel.assets.list().map(({ path }) => path);
      ui.menu(left, bottom + 2, [
        { label: 'Prototype', run: take(PROTOTYPE) },
        { label: 'Default', run: take('') },
        ...paths
          .filter((path) => path.endsWith('.material.json') && path !== PROTOTYPE)
          .map((path) => ({ label: path.replace('.material.json', ''), run: take(path) })),
      ]);
    });
    return button;
  }

  const prototype = addPrototype(easel);

  sceneView.addSection({
    id: 'climbs',
    title: 'Stairs and Slopes',
    mount: (element) => {
      element.append(
        ui.number('Width', {
          value: settings.width,
          min: 0.1,
          step: 0.1,
          tip: 'From side to side, in metres, if you drag straight. A diagonal drag sets the width itself.',
          onChange: (width) => change({ width }),
        }).element,
        ui.number('Step Height', {
          value: settings.stepHeight,
          min: 0.02,
          step: 0.01,
          tip: 'The most that a step rises, in metres. Steps are a little lower if that makes them fit.',
          onChange: (stepHeight) => change({ stepHeight }),
        }).element,
        ui.number('Step Depth', {
          value: settings.stepDepth,
          min: 0.05,
          step: 0.01,
          tip: 'From the front of a step to its back, in metres',
          onChange: (stepDepth) => change({ stepDepth }),
        }).element,
        ui.checkbox('Solid Stairs', {
          value: settings.solid,
          tip: 'Fills the space below the steps',
          onChange: (solid) => change({ solid }),
        }).element,
      );
    },
  });

  sceneView.addSection({
    id: 'cutouts',
    title: 'Cutouts',
    mount: (element) => {
      const depth = ui.number('Depth', {
        value: settings.depth,
        min: 0,
        step: 0.1,
        tip: 'How deep cutouts go, in metres. 0 goes through. The wheel changes it while you drag a cutout.',
        onChange: (value) => change({ depth: value }),
      });
      depthField = depth;
      element.append(depth.element, ui.note('A depth of 0 cuts all the way through.'));
    },
  });

  sceneView.addSection({
    id: 'selection',
    title: 'Selected Blocks',
    mount: (element) => mountActions(element),
  });

  /** Buttons for the selected blocks, which are disabled while they have nothing to do. */
  function mountActions(element: HTMLElement): () => void {
    const fillButton = ui.button('Fill Cutouts', fillSelected, {
      tip: 'Makes each block one box or cylinder again',
    });
    const combineButton = ui.button('Combine into One Mesh', combine, {
      tip: 'Makes one object with one mesh of the selected blocks, cylinders, stairs and slopes',
    });
    const update = (): void => {
      fillButton.disabled = !selectedBlocks().some(isCut);
      combineButton.disabled = blocksToCombine() === null;
    };
    element.append(ui.buttons(fillButton, combineButton));
    update();
    const listeners = [scene.on('selected', update), scene.on('changed', update)];
    return () => listeners.forEach((listener) => listener.remove());
  }

  const edits = createEdits(easel, {
    blockOf,
    piecesOf,
    pieceFrom,
    meshPathOf,
    writeMeshes,
    changeBlocks,
  });
  sceneView.addDrawing(edits.draw);

  easel.inspector.addSection({
    id: 'block',
    title: 'Map Object',
    when: (objects) => objects.every(({ id }) => blockOf(id) !== null),
    mount: (element, objects) => {
      // Of each piece that is selected, the whole block. It stays the same if a piece goes away.
      const ids = [...new Set(objects.map(({ id }) => blockOf(id)!.id))];
      const removeProperties = mountProperties(easel, edits, element, {
        blocks: () => ids.map((id) => scene.get(id)).filter((block) => block !== null),
        materialButton,
        describe,
      });
      const removeActions = mountActions(element);
      return () => {
        removeProperties();
        removeActions();
      };
    },
  });

  /** What a block is made of, which its sizes do not tell. */
  function describe(block: SceneObject): string {
    const { kind, sizes, steps } = edits.valuesOf(block);
    if (kind === 'mesh') return `One mesh: ${rendererOf(block.components)!['mesh']}`;
    if (kind === 'slope') {
      const angle = (Math.atan2(sizes.height!, sizes.length!) * 180) / Math.PI;
      return `A slope of ${Math.round(angle)}°`;
    }
    if (kind === 'stairs') {
      const height = Math.round((sizes.height! / steps!) * 1000) / 1000;
      return `Stairs with ${steps} ${steps === 1 ? 'step' : 'steps'}, each ${height} m high`;
    }
    const pieces = piecesOf(block);
    if (pieces.length !== 1) return `Made of ${pieces.length} pieces`;
    const { base, cuts } = pieces[0]!.shape;
    const holes = cuts.length === 1 ? 'one cutout' : `${cuts.length} cutouts`;
    return `One ${base.round === null ? 'box' : 'cylinder'}${cuts.length > 0 ? ` with ${holes}` : ''}`;
  }

  easel.commands.add({
    id: 'fill',
    title: 'Fill Cutouts',
    forObjects: true,
    enabled: () => selectedBlocks().some(isCut),
    run: fillSelected,
  });
  easel.commands.add({
    id: 'combine',
    title: 'Combine into One Mesh',
    forObjects: true,
    enabled: () => blocksToCombine() !== null,
    run: combine,
  });
  easel.commands.add({
    id: 'select-all',
    title: 'Select All Blocks',
    run: () => {
      scene.select(allBlocks().map(({ id }) => id));
    },
  });
}

/** Moves between two spaces, of which it only has to ask about four points. */
function mapping(move: (point: Vec3) => Vec3): {
  /** Whether boxes stay boxes: it only turns by quarters. */
  isInLine: boolean;
  /** Only if it is in line. */
  shape(shape: Shape): Shape;
  triangle(triangle: Triangle): Triangle;
} {
  const origin = move([0, 0, 0]);
  const [x, y, z] = (
    [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ] as Vec3[]
  ).map((axis) => minus(move(axis), origin)) as [Vec3, Vec3, Vec3];
  const point = ([a, b, c]: Vec3): Vec3 =>
    [0, 1, 2].map((i) => origin[i]! + x[i]! * a + y[i]! * b + z[i]! * c) as Vec3;
  const solid = ({ box, round }: Solid): Solid => ({
    box: boundsOf([box.min, box.max].map(point).map((p) => ({ min: p, max: p }))),
    round: round === null ? null : mainAxis([x, y, z][round]!),
  });
  const isInLine = [x, y, z].every(
    (axis) => axis.filter((value) => Math.abs(value) > 1e-4).length === 1,
  );
  return {
    isInLine,
    shape: ({ base, cuts }) => ({ base: solid(base), cuts: cuts.map(solid) }),
    triangle: ({ points, normals, ...rest }) => ({
      ...rest,
      points: points.map(point) as Triangle['points'],
      ...(normals
        ? { normals: normals.map((n) => turnNormal(n, [x, y, z])) as Triangle['normals'] & {} }
        : {}),
    }),
  };
}

/** Without a list of boxes, of which a large mesh would have too many. */
function boundsAround(points: readonly Vec3[]): Box {
  const [min, max]: [Vec3, Vec3] = [[...points[0]!], [...points[0]!]];
  for (const point of points) {
    for (const axis of [0, 1, 2] as const) {
      min[axis] = Math.min(min[axis], point[axis]);
      max[axis] = Math.max(max[axis], point[axis]);
    }
  }
  return { min, max };
}

function plus(a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function minus(a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
