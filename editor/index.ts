import {
  boundsOf,
  boxAround,
  cellRange,
  centerOf,
  edgesOf,
  lineFrom,
  mainAxis,
  overlaps,
  sizeOf,
  subtract,
  type Box,
} from './boxes';
import { planClimb, slopeBox, slopeLines, stepsOf, turnOf, widthOf, type Climb } from './climbs';
import { deeper, holeOf, type Cut } from './cuts';
import type {
  ComponentData,
  Control,
  Draw,
  Easel,
  NewObject,
  SceneObject,
  ToolPointer,
  Vec3,
} from './easel';
import {
  isLevel,
  meshOf,
  outsideOf,
  trianglesOf,
  unitSlope,
  type SlotBox,
  type Triangle,
} from './surfaces';

/** Marks the objects that are blocks. Their children are boxes, so games need nothing of this. */
const BLOCK = 'map-block';
/** Also marks the blocks that are stairs, which are not one box with holes. */
const STAIRS = 'map-stairs';
/** Marks the piece of a slope. */
const SLOPE = 'map-slope';
/** The folder in `public/` for the meshes that this package writes. */
const MESHES = 'map-prototyper/';
/** The most that Height can be, in metres. */
const MAX_HEIGHT = 10;
const BLUE = '#4aa3ff';
const RED = '#ff5a4a';

const BLOCK_ICON =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linejoin="round"><path d="M8 1.5 14 5v6l-6 3.5L2 11V5zM2 5l6 3.5L14 5M8 8.5v6"/></svg>';
const CUT_ICON =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linejoin="round"><path d="M1.5 2.5h13v11h-13z"/><path d="M6 13.5v-7h4v7" stroke-dasharray="2 1.2"/></svg>';
const STAIRS_ICON =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linejoin="round"><path d="M1.5 13.5h13v-11h-3.25v2.75H8V8H4.75v2.75H1.5z"/></svg>';
const SLOPE_ICON =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linejoin="round"><path d="M1.5 13.5h13v-10z"/></svg>';

/** One of the boxes that a block is made of. */
interface Piece {
  id: string;
  /** In the space of the block. */
  box: Box;
  components: ComponentData[];
}

/** A cut that is dragged, and where. */
interface DraggedCut extends Cut {
  block: string;
  /** A point on the side and its normal, in the world. */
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
    material: '',
    collision: true,
    /** Of stairs and slopes that are dragged straight, from side to side. */
    width: 2,
    stepHeight: 0.2,
    stepDepth: 0.3,
    /** Whether stairs go down to the lower surface. */
    solid: true,
    ...storage.get('settings', {}),
  };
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
      const { position, scale, rotation, components } = scene.get(id)!;
      const isBox = components.some(({ mesh }) => mesh === 'builtin:cube');
      if (!isBox || rotation.some((angle) => angle !== 0)) return [];
      return [{ id, box: boxAround(position, scale), components: [...components] }];
    });
  }

  function pieceFrom(box: Box, components: ComponentData[]): NewObject {
    return { name: 'Piece', position: centerOf(box), scale: sizeOf(box), components };
  }

  function selectedBlocks(): SceneObject[] {
    const blocks = scene.selection.map(blockOf).filter((block) => block !== null);
    return [...new Map(blocks.map((block) => [block.id, block])).values()];
  }

  /** The components of a new piece. */
  function newComponents(mesh: string, collider: object): ComponentData[] {
    const materials = settings.material ? { materials: [settings.material] } : {};
    return [
      { type: 'mesh-renderer', mesh, ...materials },
      ...(settings.collision ? [{ type: 'collider', ...collider }] : []),
    ];
  }

  /** @param boxes In the world. */
  function addBlock(name: string, boxes: Box[], tags: string[] = []): void {
    const { min, max } = boundsOf(boxes);
    const position: Vec3 = [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2];
    const components = newComponents('builtin:cube', {});
    const children = boxes.map((box) =>
      pieceFrom({ min: minus(box.min, position), max: minus(box.max, position) }, components),
    );
    scene.step(`Add ${name}`, () => {
      scene.select(scene.create([{ name, tags: [BLOCK, ...tags], position, children }]));
    });
  }

  /** @param box In the world. */
  async function addSlope(climb: Climb, box: Box): Promise<void> {
    // One mesh for all slopes, which have it in different sizes.
    const mesh = `${MESHES}Slope Piece.mesh.glb`;
    if (!easel.assets.list().some(({ path }) => path === mesh)) {
      await easel.assets.writeMesh(mesh, meshOf(unitSlope()).mesh);
    }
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
      scene.select(scene.create([{ name: 'Slope', tags: [BLOCK], position, children: [piece] }]));
    });
  }

  /** @param hole In the space of the block. */
  function cutOut(block: SceneObject, hole: Box): void {
    const pieces = piecesOf(block);
    const changed = pieces.filter(({ box }) => overlaps(box, hole));
    if (changed.length === 0) return;
    const rest = changed.flatMap(({ box, components }) =>
      subtract(box, hole).map((part) => pieceFrom(part, components)),
    );
    scene.step('Cut Out', () => {
      if (rest.length === 0 && changed.length === pieces.length) return scene.delete([block.id]);
      scene.delete(changed.map(({ id }) => id));
      if (rest.length > 0) scene.create(rest, block.id);
      scene.select([block.id]);
    });
  }

  /** Whether a block is one box with holes. */
  function isCut(block: SceneObject): boolean {
    return !block.tags.includes(STAIRS) && piecesOf(block).length > 1;
  }

  /** Makes blocks one box again, from end to end of what is left of them. */
  function fill(blocks: SceneObject[]): void {
    scene.step('Fill Cutouts', () => {
      for (const block of blocks.filter(isCut)) {
        const pieces = piecesOf(block);
        scene.delete(pieces.map(({ id }) => id));
        const bounds = boundsOf(pieces.map(({ box }) => box));
        scene.create([pieceFrom(bounds, pieces[0]!.components)], block.id);
      }
      scene.select(blocks.map(({ id }) => id));
    });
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
      .filter(({ tags, components }) => {
        return tags.includes(SLOPE) || components.some(({ mesh }) => mesh === 'builtin:cube');
      });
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

    // All boxes that are in line with the target become one shape. Others only within their block.
    const boxes: SlotBox[] = [];
    const triangles: Triangle[] = [];
    for (const block of blocks) {
      const shown = partsOf(block);
      const pieces = piecesOf(block).filter(({ id }) => shown.some((part) => part.id === id));
      const own = pieces.map((piece) => ({ box: piece.box, slot: slotOf(piece) }));
      const move = mapping((point) => scene.toLocal(target.id, scene.toWorld(block.id, point)));
      if (move.isInLine) {
        boxes.push(
          ...own.map(({ box, slot }) => {
            const corners = [move.point(box.min), move.point(box.max)];
            return { box: boundsOf(corners.map((p) => ({ min: p, max: p }))), slot };
          }),
        );
      } else {
        triangles.push(...outsideOf(own).map((triangle) => move.triangle(triangle)));
      }
      for (const part of shown.filter(({ id }) => !pieces.some((piece) => piece.id === id))) {
        const entity = sceneView.entityOf(part.id);
        const drawn = entity ? trianglesOf(entity) : [];
        if (drawn.length === 0) throw new Error(`${part.name} is not loaded yet. Try again.`);
        const toTarget = mapping((point) => scene.toLocal(target.id, point));
        triangles.push(
          ...drawn.map(({ points, slot }) =>
            toTarget.triangle({ points, slot: slotOf(part, slot) }),
          ),
        );
      }
    }
    const { mesh, slots } = meshOf([...outsideOf(boxes), ...triangles]);
    const path = newMeshPath(target.name);
    await easel.assets.writeMesh(path, mesh);
    if (![target, ...parts].every(({ id }) => scene.get(id))) {
      throw new Error('The blocks were changed meanwhile. Combine them again.');
    }

    const all = parts.flatMap(({ components }) => components);
    const collider = all.find(({ type }) => type === 'collider');
    // Without its shape and size, which the mesh has now.
    const kept = ['friction', 'bounciness', 'groups', 'mask', 'trigger'];
    const given = Object.entries(collider ?? {}).filter(([field]) => kept.includes(field));
    const components: ComponentData[] = [
      { ...rendererOf(all)!, mesh: path, materials: slots.map((slot) => materials[slot]!) },
      ...(collider
        ? [{ type: 'collider', shape: 'triangle-mesh', ...Object.fromEntries(given) }]
        : []),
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
      const tags = [...new Set([...target.tags, BLOCK])].filter((tag) => tag !== STAIRS);
      scene.update([{ id: target.id, tags, components }]);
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

  /** The block that is dragged, from the first cell to the last, or the cell under the mouse. */
  let floor: { start: Vec3; end: Vec3; isDragged: boolean } | null = null;

  const newBox = ({ start, end }: { start: Vec3; end: Vec3 }): Box => {
    const [minX, maxX] = cellRange(start[0], end[0], settings.grid);
    const [minZ, maxZ] = cellRange(start[2], end[2], settings.grid);
    return { min: [minX, start[1], minZ], max: [maxX, start[1] + settings.height, maxZ] };
  };

  sceneView.addTool({
    id: 'block',
    title: 'Block',
    icon: BLOCK_ICON,
    shortcut: 'B',
    hint: 'Drag on the ground or on top of something to add a block, and turn the wheel meanwhile to change its height. Esc stops.',
    pointerDown: (pointer) => {
      const start = floorUnder(pointer);
      floor = start && { start, end: start, isDragged: true };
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
      if (pointer.isDown) {
        const end = floor && pointer.onGround(floor.start[1]);
        if (floor && end) floor.end = end;
      } else {
        const start = floorUnder(pointer);
        floor = start && { start, end: start, isDragged: false };
      }
    },
    pointerUp: () => {
      if (floor) addBlock('Block', [newBox(floor)]);
      floor = null;
    },
    cancel: () => (floor = null),
    deactivate: () => (floor = null),
    draw: (draw) => {
      if (!floor) return;
      const { min, max } = newBox(floor);
      if (floor.isDragged) {
        draw.box(min, max, BLUE);
        const [width, height, depth] = sizeOf({ min, max });
        draw.label(max, `${width} × ${height} × ${depth}`);
      } else {
        draw.box(min, [max[0], min[1], max[2]], BLUE);
      }
    },
  });

  /** Where a block would stand: on the ground, or on what is under the mouse. */
  function floorUnder(pointer: ToolPointer): Vec3 | null {
    const hit = pointer.hit();
    return hit && hit.normal[1] > 0.99 ? hit.point : pointer.onGround();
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
    add: (climb) => addBlock('Stairs', newSteps(climb), [STAIRS]),
  });

  function newSteps(climb: Climb): Box[] {
    const { stepHeight, stepDepth, solid } = settings;
    return stepsOf(climb, { height: stepHeight, depth: stepDepth, solid });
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

  let cut: DraggedCut | null = null;
  /** Whether it is dragged, and not only under the mouse. */
  let isCutting = false;
  const stopCutting = (): void => {
    [cut, isCutting] = [null, false];
  };
  const holeOfCut = (): Box | null => cut && holeOf(cut, settings.grid, settings.depth);

  sceneView.addTool({
    id: 'cut',
    title: 'Cut Out',
    icon: CUT_ICON,
    shortcut: 'Shift+B',
    hint: 'Drag on the side of a block to cut a door, a window or a hole, and turn the wheel meanwhile to change its depth. Esc stops.',
    pointerDown: (pointer) => {
      cut = sideUnder(pointer);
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
      if (!pointer.isDown) {
        cut = sideUnder(pointer);
        return;
      }
      const end = cut && pointer.onPlane(cut.point, cut.normal);
      if (cut && end) cut.end = scene.toLocal(cut.block, end);
    },
    pointerUp: () => {
      const block = cut && scene.get(cut.block);
      const hole = holeOfCut();
      stopCutting();
      if (block && hole) cutOut(block, hole);
    },
    cancel: stopCutting,
    deactivate: stopCutting,
    draw: (draw) => {
      const hole = holeOfCut();
      if (cut && hole) drawBox(draw, cut.block, hole);
    },
  });

  function sideUnder(pointer: ToolPointer): DraggedCut | null {
    const hit = pointer.hit({ filter: (id) => blockOf(id)?.children.includes(id) ?? false });
    const block = hit && blockOf(hit.id);
    const pieces = block ? piecesOf(block) : [];
    const piece = pieces.find(({ id }) => id === hit?.id);
    if (!hit || !block || !piece) return null;
    const { point, normal } = hit;
    const start = scene.toLocal(block.id, point);
    const direction = minus(scene.toLocal(block.id, plus(point, normal)), start);
    const axis = mainAxis(direction);
    const isAtMax = direction[axis] > 0;
    return {
      block: block.id,
      boxes: pieces.map(({ box }) => box),
      axis,
      isAtMax,
      side: (isAtMax ? piece.box.max : piece.box.min)[axis],
      point,
      normal,
      start,
      end: start,
    };
  }

  function drawBox(draw: Draw, block: string, box: Box): void {
    for (const [from, to] of edgesOf(box)) {
      draw.line(scene.toWorld(block, from), scene.toWorld(block, to), RED);
    }
    const [width, height, depth] = sizeOf(box);
    draw.label(scene.toWorld(block, box.max), `${width} × ${height} × ${depth}`);
  }

  // --- Sidebar, Inspector and menu ----------------------------------------------------------------

  sceneView.addSection({
    id: 'blocks',
    title: 'Blocks',
    mount: (element) => {
      const material = ui.button(materialName(), () => {
        const { left, bottom } = material.getBoundingClientRect();
        const choose = (path: string) => () => {
          change({ material: path });
          material.textContent = materialName();
        };
        const paths = easel.assets.list().map(({ path }) => path);
        ui.menu(left, bottom + 2, [
          { label: 'Default', run: choose('') },
          ...paths
            .filter((path) => path.endsWith('.material.json'))
            .map((path) => ({ label: path.replace('.material.json', ''), run: choose(path) })),
        ]);
      });
      const height = ui.number('Height', {
        value: settings.height,
        min: 0.1,
        max: MAX_HEIGHT,
        step: 0.1,
        slider: true,
        tip: 'Of new blocks, in metres. The wheel changes it while you drag a block.',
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
          tip: 'Gives new blocks, stairs and slopes colliders',
          onChange: (collision) => change({ collision }),
        }).element,
      );
    },
  });

  function materialName(): string {
    return settings.material.split('/').at(-1)?.replace('.material.json', '') || 'Default';
  }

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
      element.append(depth.element, ui.note('A depth of 0 cuts through the whole block.'));
    },
  });

  sceneView.addSection({
    id: 'selection',
    title: 'Selected Blocks',
    mount: (element) => mountActions(element),
  });

  /** Buttons for the selected blocks, which are disabled while they have nothing to do. */
  function mountActions(element: HTMLElement): () => void {
    const fillButton = ui.button('Fill Cutouts', () => fill(selectedBlocks()), {
      tip: 'Makes each block one box again',
    });
    const combineButton = ui.button('Combine into One Mesh', combine, {
      tip: 'Makes one object with one mesh of the selected blocks, stairs and slopes',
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

  easel.inspector.addSection({
    id: 'block',
    title: 'Map Block',
    when: (objects) => objects.length === 1 && blockOf(objects[0]!.id) !== null,
    mount: (element, [object]) => {
      const text = ui.note('');
      const update = (): void => {
        const block = blockOf(object!.id);
        if (!block) return;
        const mesh = rendererOf(block.components)?.['mesh'];
        if (typeof mesh === 'string') {
          text.textContent = `One mesh: ${mesh}`;
          return;
        }
        const pieces = piecesOf(block);
        if (pieces.length === 0) {
          text.textContent = 'A slope';
          return;
        }
        const size = sizeOf(boundsOf(pieces.map(({ box }) => box))).join(' × ');
        const count = pieces.length === 1 ? 'one box' : `${pieces.length} boxes`;
        text.textContent = `${size} m, made of ${count}`;
      };
      element.append(text);
      update();
      const listener = scene.on('changed', update);
      const removeActions = mountActions(element);
      return () => {
        listener.remove();
        removeActions();
      };
    },
  });

  easel.commands.add({
    id: 'fill',
    title: 'Fill Cutouts',
    forObjects: true,
    enabled: () => selectedBlocks().some(isCut),
    run: () => fill(selectedBlocks()),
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
      const blocks = scene.objects().filter(({ tags }) => tags.includes(BLOCK));
      scene.select(blocks.map(({ id }) => id));
    },
  });
}

function rendererOf(components: readonly ComponentData[]): ComponentData | undefined {
  return components.find(({ type }) => type === 'mesh-renderer');
}

/** Moves between two spaces, of which it only has to ask about four points. */
function mapping(move: (point: Vec3) => Vec3): {
  /** Whether boxes stay boxes: it only turns by quarters. */
  isInLine: boolean;
  point(point: Vec3): Vec3;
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
  const isInLine = [x, y, z].every(
    (axis) => axis.filter((value) => Math.abs(value) > 1e-4).length === 1,
  );
  return {
    isInLine,
    point,
    triangle: ({ points, slot }) => ({ points: points.map(point) as Triangle['points'], slot }),
  };
}

function plus(a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function minus(a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
