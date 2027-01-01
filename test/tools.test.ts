import { beforeEach, expect, it, vi } from 'vitest';
import type { Hit, SceneObject, ToolPointer, Vec3 } from '../editor/easel';
import { activate } from '../editor/index';
import { createFakeEasel } from './fake-easel';

let fake: ReturnType<typeof createFakeEasel>;
beforeEach(() => {
  fake = createFakeEasel();
  activate(fake.easel);
});

/** Drags a tool between two places, which are on the same side of an object if there is a hit. */
async function drag(tool: string, from: Vec3, to: Vec3, hit?: Pick<Hit, 'id' | 'normal'>) {
  const pointer = (point: Vec3, isDown: boolean) =>
    ({
      isDown,
      hit: () => (hit ? { ...hit, point, distance: 1 } : null),
      onGround: () => point,
      onPlane: () => point,
    }) as unknown as ToolPointer;
  const { pointerDown, pointerMove, pointerUp } = fake.tools.get(tool)!;
  pointerDown!(pointer(from, true));
  pointerMove!(pointer(to, true));
  pointerUp!(pointer(to, false));
  // What it does can write files first.
  await new Promise((resolve) => setTimeout(resolve));
}

const pieces = (): SceneObject[] =>
  fake.easel.scene.objects().filter(({ name }) => name === 'Piece');
const block = (): SceneObject => fake.easel.scene.get(fake.easel.scene.selection[0]!)!;
const UP: Vec3 = [0, 1, 0];

it('adds a cylinder from its middle to its edge', async () => {
  await drag('cylinder', [0, 0, 0], [1.1, 0, 0]);
  expect(block()).toMatchObject({ name: 'Cylinder', position: [0, 0, 0], tags: ['map-block'] });
  expect(pieces()).toMatchObject([
    {
      position: [0, 1.5, 0],
      scale: [2, 3, 2],
      components: [
        { type: 'mesh-renderer', mesh: 'map-prototyper/Cylinder Piece.mesh.glb' },
        { type: 'collider', shape: 'cylinder', height: 1 },
      ],
    },
  ]);
  // All cylinders share one mesh.
  await drag('cylinder', [5, 0, 0], [5.5, 0, 0]);
  expect(fake.written).toHaveLength(1);
});

it('makes new blocks static, so that the game draws them together', async () => {
  const { scene } = fake.easel;
  await drag('block', [0, 0, 0], [2, 0, 2]);
  const id = block().id;
  await drag('cut', [0.6, 3, 0.6], [1.4, 3, 1.4], { id: pieces()[0]!.id, normal: UP });
  expect(pieces().length).toBeGreaterThan(1);
  const isStatic = (object: object): boolean => 'static' in object && object.static === true;
  expect([block(), ...pieces()].every(isStatic)).toBe(true);
  expect(block().id).toBe(id);
  fake.undo();
  fake.undo();
  expect(scene.objects()).toEqual([]); // it was one step with adding the block
  await drag('slope', [0, 0, 0], [0, 3, 4]);
  expect(scene.objects().every(isStatic)).toBe(true);
});

it('still works in an Easel that does not know of static objects', async () => {
  fake = createFakeEasel({}, false);
  activate(fake.easel);
  await drag('block', [0, 0, 0], [2, 0, 2]);
  expect(block()).toMatchObject({ name: 'Block' });
  expect(block()).not.toHaveProperty('static');
});

it('adds a cylinder sideways on a wall, which can be cut like others', async () => {
  const { scene } = fake.easel;
  await drag('block', [0, 0, 0], [0.4, 0, 3.9]);
  const wall = { id: pieces()[0]!.id, normal: [1, 0, 0] as Vec3 };
  await drag('cylinder', [0.5, 1.6, 2.1], [0.5, 1.6, 2.6], wall);
  const pipe = block();
  expect(pipe).toMatchObject({ position: [0.5, 1.5, 2], rotation: [90, 90, 0] });
  const [piece] = scene.get(pipe.id)!.children;
  expect(scene.get(piece!)).toMatchObject({ position: [0, 1.5, 0], scale: [1, 3, 1] });
  scene.toWorld(piece!, [0, 0.5, 0]).forEach((value, i) => {
    expect(value).toBeCloseTo([3.5, 1.5, 2][i]!);
  });

  await drag('round-cut', [3.5, 1.5, 2], [3.5, 1.5, 2.25], { id: piece!, normal: [1, 0, 0] });
  expect(scene.get(scene.get(pipe.id)!.children[0]!)!.tags).toEqual([
    'map-cylinder',
    'map-cut y -0.25 -0.5 -0.25 0.25 0.5 0.25',
  ]);
});

it('adds a cylinder at a right angle to the round side of another one, if it is close', async () => {
  await drag('cylinder', [0, 0, 0], [1, 0, 0]);
  const { id } = pieces()[0]!;
  const facing = (degrees: number): Vec3 => {
    const angle = (degrees * Math.PI) / 180;
    return [Math.cos(angle), 0, Math.sin(angle)];
  };
  await drag('cylinder', [0.99, 1, 0.1], [0.99, 1.25, 0.1], { id, normal: facing(5.625) });
  expect(block()).toMatchObject({ position: [0.99, 1, 0], rotation: [90, 90, 0] });
  await drag('cylinder', [0.8, 1, 0.5], [0.8, 1.25, 0.5], { id, normal: facing(28.125) });
  expect(block().rotation).toEqual([90, 61.875, 0]);
});

it.each<[string, Vec3, Vec3, Vec3]>([
  // The height is 3 m, away from the face, and the other two sizes are 2 m and 1 m.
  ['right', [1, 0, 0], [6.5, 4, 4.5], [3, 2, 1]],
  ['left', [-1, 0, 0], [3.5, 4, 4.5], [3, 2, 1]],
  ['front', [0, 0, 1], [4.5, 4, 6.5], [1, 2, 3]],
  ['back', [0, 0, -1], [4.5, 4, 3.5], [1, 2, 3]],
  ['top', [0, 1, 0], [4.5, 5, 5], [1, 3, 2]],
  ['bottom', [0, -1, 0], [4.5, 2, 5], [1, 3, 2]],
])('adds an upright block on the %s of something', async (_, normal, position, scale) => {
  // In cells of 0.5 m, from the face at 5 m.
  const to: Vec3 =
    normal[1] !== 0 ? [4.9, 5, 5.9] : normal[0] !== 0 ? [5, 5.9, 4.9] : [4.9, 5.9, 5];
  const from: Vec3 =
    normal[1] !== 0 ? [4.1, 5, 4.1] : normal[0] !== 0 ? [5, 4.1, 4.1] : [4.1, 4.1, 5];
  await drag('block', from, to, { id: 'something', normal });
  expect(block()).toMatchObject({ position, rotation: [0, 0, 0] });
  expect(pieces()[0]!.scale).toEqual(scale);
});

it('turns a block like the wall or slope that it is on', async () => {
  await drag('block', [0, 1, 0], [0, 1, 0], { id: 'something', normal: [0.5, 0, Math.sqrt(0.75)] });
  expect(block().rotation).toEqual([0, 30, 0]);
  expect(pieces()[0]!.scale).toEqual([0.5, 0.5, 3]);
  await drag('block', [0, 1, 0], [0, 1, 0], { id: 'something', normal: [0, 0.8, 0.6] });
  expect(block().rotation).toEqual([36.87, 0, 0]);
});

it('keeps blocks and cylinders upright if they do not follow faces', async () => {
  const wall = { id: 'something', normal: [1, 0, 0] as Vec3 };
  fake = createFakeEasel({ followFaces: false });
  activate(fake.easel);
  await drag('block', [0, 0, 0], [0, 0, 0], wall);
  expect(block()).toMatchObject({ position: [0.25, 0, 0.25], rotation: [0, 0, 0] });
  await drag('cylinder', [0, 0, 0], [1, 0, 0], wall);
  expect(block()).toMatchObject({ position: [0, 0, 0], rotation: [0, 0, 0] });
});

it('makes a pipe of a cylinder, with a hole in its side, and fills it again', async () => {
  const { scene } = fake.easel;
  await drag('cylinder', [0, 0, 0], [1, 0, 0]);
  await drag('round-cut', [0.1, 3, 0], [0.6, 3, 0], { id: pieces()[0]!.id, normal: UP });
  expect(pieces()).toMatchObject([
    { scale: [2, 3, 2], tags: ['map-cylinder', 'map-cut y -0.25 -0.5 -0.25 0.25 0.5 0.25'] },
  ]);
  expect(pieces()[0]!.components).toMatchObject([
    { mesh: fake.written[1]!.path },
    { shape: 'triangle-mesh' },
  ]);
  expect(pieces()[0]!.components[1]).not.toHaveProperty('height');

  await drag('cut', [0.95, 0.1, 0.1], [0.95, 0.1, 0.1], {
    id: pieces()[0]!.id,
    normal: [0.95, 0, 0.3],
  });
  expect(pieces()[0]!.tags).toHaveLength(3);

  scene.select([block().id]);
  expect(fake.commands.get('fill')!.enabled!()).toBe(true);
  await fake.commands.get('fill')!.run({ parent: null });
  expect(pieces()).toMatchObject([{ scale: [2, 3, 2], tags: ['map-cylinder'] }]);
  expect(pieces()[0]!.components[1]).toEqual({ type: 'collider', shape: 'cylinder', height: 1 });
  expect(fake.commands.get('fill')!.enabled!()).toBe(false);
});

it('cuts round holes in a wall, which share a mesh, and only makes one of what is around', async () => {
  await drag('block', [0.1, 0, 0.1], [3.9, 0, 0.1]);
  const front = (): Pick<Hit, 'id' | 'normal'> => {
    const wall = pieces().find(({ tags }) => tags.length === 0)!;
    return { id: wall.id, normal: [0, 0, -1] };
  };
  await drag('round-cut', [1, 1.5, 0], [1.5, 1.5, 0], front());
  const isCube = ({ components }: SceneObject): boolean =>
    components[0]!['mesh'] === 'builtin:cube';
  expect(pieces().filter(isCube)).toHaveLength(4);
  expect(pieces().filter((piece) => !isCube(piece))).toMatchObject([{ scale: [1, 1, 0.5] }]);
  await drag('round-cut', [3, 1.5, 0], [3.25, 1.5, 0], front());
  expect(pieces().filter((piece) => !isCube(piece))).toHaveLength(2);
  expect(fake.written).toHaveLength(1);

  await fake.commands.get('fill')!.run({ parent: null });
  expect(pieces()).toMatchObject([{ position: [0, 1.5, 0], scale: [4, 3, 0.5], tags: [] }]);
});

it('deletes a cylinder of which nothing is left, and cuts one after the other', async () => {
  await drag('cylinder', [0, 0, 0], [0.5, 0, 0]);
  const hit = { id: pieces()[0]!.id, normal: UP };
  void drag('round-cut', [0, 3, 0], [0.25, 3, 0], hit);
  await drag('round-cut', [0, 3, 0], [2, 3, 0], hit);
  await vi.waitFor(() => expect(fake.easel.scene.objects()).toEqual([]));
});

it('combines a turned pipe with the wall that it touches', async () => {
  const { scene } = fake.easel;
  await drag('cylinder', [0, 0, 0], [1, 0, 0]);
  await drag('round-cut', [0, 3, 0], [0.5, 3, 0], { id: pieces()[0]!.id, normal: UP });
  const pipe = block().id;
  await drag('block', [1.1, 0, -0.9], [1.9, 0, 0.9]);
  scene.update([{ id: pipe, rotation: [0, 90, 0] }]);
  scene.select([pipe, block().id]);
  await fake.commands.get('combine')!.run({ parent: null });
  const { path, mesh } = fake.written.at(-1)!;
  expect(path).toBe('map-prototyper/Block.mesh.glb');
  expect(Array.from(mesh.positions).every(Number.isFinite)).toBe(true);
  expect(mesh.normals).toHaveLength(mesh.positions.length);
  expect(scene.objects()).toHaveLength(1);
});
