import { beforeEach, expect, it, vi } from 'vitest';
import type { SceneObject, ToolPointer, Vec3 } from '../editor/easel';
import { activate } from '../editor/index';
import { createFakeEasel, FakeElement } from './fake-easel';

let fake: ReturnType<typeof createFakeEasel>;
const start = (settings: object = {}): void => {
  fake = createFakeEasel(settings);
  activate(fake.easel);
};
beforeEach(() => {
  vi.stubGlobal('document', { createElement: () => new FakeElement() });
  start();
});

const settle = () => new Promise((resolve) => setTimeout(resolve));

/** Drags a tool, on the ground or on a side of an object. */
async function drag(tool: string, from: Vec3, to: Vec3, hit?: { id: string; normal: Vec3 }) {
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
  await settle();
  return fake.easel.scene.selection[0]!;
}

const get = (id: string): SceneObject => fake.easel.scene.get(id)!;
const piecesOf = (id: string): SceneObject[] => get(id).children.map(get);
const select = (...ids: string[]): void => fake.easel.scene.select(ids);

/** Adds stairs as the tool does, which needs the surfaces that a view has. */
function addStairs(count: number, rise: number, tags = ['map-block', 'map-stairs']): string {
  const [id] = fake.easel.scene.create([
    {
      name: 'Stairs',
      tags,
      children: Array.from({ length: count }, (_, i) => ({
        name: 'Piece',
        position: [i * 0.3, ((i + 1) * rise) / 2, 0] as Vec3,
        scale: [0.3, (i + 1) * rise, 2] as Vec3,
        components: [{ type: 'mesh-renderer', mesh: 'builtin:cube' }, { type: 'collider' }],
      })),
    },
  ]);
  return id!;
}

it('sets the height of many walls at once, in one step to undo', async () => {
  const walls = [
    await drag('block', [0, 0, 0], [3.9, 0, 0]),
    await drag('block', [0, 0, 5], [0, 0, 8.9]),
  ];
  const low = await drag('block', [9, 0, 9], [9, 0, 9]);
  fake.easel.scene.update([
    { id: piecesOf(low)[0]!.id, position: [0, 0.5, 0], scale: [0.5, 1, 0.5] },
  ]);
  select(...walls, low);
  const inspector = fake.inspect()!;
  expect(inspector.labels()).toEqual(['Width', 'Height', 'Depth', 'Collision']);
  expect(inspector.text()).toContain('3 blocks');
  // They differ, so there is no height to show.
  expect(inspector.value('Height')).toBeNaN();

  const before = fake.steps.length;
  for (const height of [2, 3.5, 5]) inspector.drag('Height', height);
  await inspector.release();
  expect(fake.steps.slice(before).map(({ label }) => label)).toEqual(['Change Height']);
  for (const id of [...walls, low]) {
    expect(piecesOf(id)).toMatchObject([{ position: [0, 2.5, 0], scale: { 1: 5 } }]);
  }
  expect(inspector.value('Height')).toBe(5);
  expect(piecesOf(walls[0]!)[0]!.scale).toEqual([4, 5, 0.5]);
  fake.undo();
  await settle();
  expect(piecesOf(low)[0]!.scale[1]).toBe(1);
  expect(inspector.value('Height')).toBeNaN();
});

it('brings back a door frame that was gone during a drag, and keeps the pieces', async () => {
  const wall = await drag('block', [0, 0, 0], [3.9, 0, 0]);
  const front = { id: piecesOf(wall)[0]!.id, normal: [0, 0, -1] as Vec3 };
  await drag('cut', [1.6, 0.1, 0], [2.4, 1.9, 0], front);
  const before = piecesOf(wall);
  expect(before).toHaveLength(3);
  const inspector = fake.inspect()!;
  inspector.drag('Height', 1);
  expect(piecesOf(wall)).toHaveLength(2);
  inspector.drag('Height', 4);
  await inspector.release();
  const after = piecesOf(wall);
  expect(after).toHaveLength(3);
  expect(after.map(({ position, scale }) => position[1] + scale[1] / 2)).toEqual([4, 4, 4]);
  expect(after.map(({ position, scale }) => position[1] - scale[1] / 2)).toEqual([0, 0, 2]);
  expect(after.slice(0, 2).map(({ id }) => id)).toEqual(before.slice(0, 2).map(({ id }) => id));
  expect(fake.easel.scene.selection).toEqual([wall]);
});

it('changes the radius of a pipe, and writes its mesh only once it is let go', async () => {
  const pipe = await drag('cylinder', [0, 0, 0], [1, 0, 0]);
  const top = { id: piecesOf(pipe)[0]!.id, normal: [0, 1, 0] as Vec3 };
  await drag('round-cut', [0, 3, 0], [0.5, 3, 0], top);
  const [piece] = piecesOf(pipe);
  fake.easel.scene.update([{ id: piece!.id, tags: [...piece!.tags, 'mine'] }]);
  const files = fake.written.length;
  const inspector = fake.inspect()!;
  expect(inspector.labels()).toEqual(['Height', 'Radius', 'Collision']);
  expect(inspector.text()).toContain('One cylinder with one cutout');
  // Another height needs no other mesh.
  inspector.drag('Height', 4);
  expect(piecesOf(pipe)[0]!.scale).toEqual([2, 4, 2]);
  await inspector.release();
  expect(fake.written).toHaveLength(files);

  for (const radius of [1.2, 1.5, 2]) inspector.drag('Radius', radius);
  expect(piecesOf(pipe)[0]!.scale).toEqual([2, 4, 2]);
  await inspector.release();
  expect(fake.written).toHaveLength(files + 1);
  expect(piecesOf(pipe)).toMatchObject([
    {
      id: piece!.id,
      scale: [4, 4, 4],
      tags: ['mine', 'map-cylinder', 'map-cut y -0.125 -0.5 -0.125 0.125 0.5 0.125'],
      components: [{ mesh: fake.written.at(-1)!.path }, { shape: 'triangle-mesh' }],
    },
  ]);
  // Narrower than the hole there would be nothing, so it stays as it is.
  inspector.drag('Radius', 0.3);
  await inspector.release();
  expect(inspector.value('Radius')).toBe(2);
});

it('shows the fields again if the Inspector is rebuilt while files are written', async () => {
  const pipe = await drag('cylinder', [0, 0, 0], [1, 0, 0]);
  const top = { id: piecesOf(pipe)[0]!.id, normal: [0, 1, 0] as Vec3 };
  await drag('round-cut', [0, 3, 0], [0.5, 3, 0], top);
  const first = fake.inspect()!;
  first.drag('Radius', 2);
  const released = first.release();
  first.close();
  const second = fake.inspect()!;
  expect(second.labels()).toContain('Radius');
  await released;
  expect(second.value('Radius')).toBe(2);
});

it('does what was changed while files were written', async () => {
  const pipe = await drag('cylinder', [0, 0, 0], [1, 0, 0]);
  const top = { id: piecesOf(pipe)[0]!.id, normal: [0, 1, 0] as Vec3 };
  await drag('round-cut', [0, 3, 0], [0.5, 3, 0], top);
  const inspector = fake.inspect()!;
  inspector.drag('Radius', 2);
  const released = inspector.release();
  inspector.drag('Height', 5);
  await inspector.release();
  await released;
  expect(piecesOf(pipe)[0]!.scale).toEqual([4, 5, 4]);
});

it('changes the steps of stairs, also of those without a tag about them', async () => {
  const id = addStairs(5, 0.2);
  select(id);
  const inspector = fake.inspect()!;
  expect(inspector.labels()).toEqual([
    'Width',
    'Height',
    'Step Height',
    'Step Depth',
    'Solid Stairs',
    'Collision',
  ]);
  expect(['Width', 'Height', 'Step Height', 'Step Depth'].map(inspector.value)).toEqual([
    2, 1, 0.2, 0.3,
  ]);
  inspector.drag('Step Height', 0.1);
  await inspector.release();
  expect(piecesOf(id)).toHaveLength(10);
  expect(piecesOf(id).every(({ components }) => components.length === 2)).toBe(true);
  expect(get(id).tags).toEqual(['map-block', 'map-stairs', 'map-steps +x 0.1']);
  expect(inspector.text()).toContain('Stairs with 10 steps, each 0.1 m high');
  inspector.drag('Step Depth', 0.5);
  await inspector.release();
  const [first, last] = [piecesOf(id)[0]!, piecesOf(id).at(-1)!];
  expect(last.position[0] + last.scale[0] / 2).toBeCloseTo(1.35);
  expect(first.position[0] - first.scale[0] / 2).toBeCloseTo(1.35 - 5);

  // Fewer steps, of which one was selected itself.
  select(piecesOf(id).at(-1)!.id);
  const other = fake.inspect()!;
  other.drag('Step Height', 0.5);
  await other.release();
  expect(piecesOf(id)).toHaveLength(2);
  expect(fake.easel.scene.selection).toEqual([id]);
  other.drag('Solid Stairs', false);
  await other.release();
  expect(piecesOf(id).map(({ scale }) => scale[1])).toEqual([0.5, 0.5]);
});

it('shows what different objects have in common, and what cannot be resized', async () => {
  const block = await drag('block', [0, 0, 0], [1, 0, 0]);
  const cylinder = await drag('cylinder', [5, 0, 0], [6, 0, 0]);
  select(block, cylinder, addStairs(3, 0.2));
  expect(fake.inspect()!.labels()).toEqual(['Height', 'Collision']);

  const [, , ...top] = piecesOf(addStairs(4, 0.2));
  const cut = top[0]!.parent!;
  fake.easel.scene.delete([top[0]!.id]);
  select(block, cut);
  const inspector = fake.inspect()!;
  expect(inspector.labels()).toEqual(['Width', 'Height', 'Depth', 'Collision']);
  expect(inspector.text()).toContain('1 of these cannot be resized');
  inspector.drag('Height', 1);
  await inspector.release();
  expect(piecesOf(block)[0]!.scale[1]).toBe(1);
  expect(piecesOf(cut)).toHaveLength(3);

  const [lamp] = fake.easel.scene.create([{ name: 'Lamp' }]);
  select(block, lamp!);
  expect(fake.inspect()).toBeNull();
});

it('gives all pieces of what is selected a collider, or none', async () => {
  const block = await drag('block', [0, 0, 0], [1, 0, 0]);
  start({ collision: false });
  const cylinder = await drag('cylinder', [5, 0, 0], [6, 0, 0]);
  expect(block).toBeTruthy();
  const inspector = fake.inspect()!;
  expect(inspector.value('Collision')).toBe(false);
  inspector.drag('Collision', true);
  expect(piecesOf(cylinder)[0]!.components[1]).toEqual({
    type: 'collider',
    shape: 'cylinder',
    height: 1,
  });
  await settle();
  expect(inspector.value('Collision')).toBe(true);
  inspector.drag('Collision', false);
  expect(piecesOf(cylinder)[0]!.components).toHaveLength(1);
});

it('selects whole blocks with a click, and several with a rectangle', async () => {
  const blocks = [
    await drag('block', [0, 0, 0], [0, 0, 0]),
    await drag('block', [2, 0, 0], [2, 0, 0]),
    await drag('cylinder', [5, 0, 0], [5.5, 0, 0]),
  ];
  const { pointerDown, pointerMove, pointerUp } = fake.tools.get('select')!;
  const pointer = (x: number, y: number, hit: string | null, ctrl = false, isDown = true) =>
    ({ x, y, ctrl, shift: false, isDown, hit: () => hit && { id: hit } }) as unknown as ToolPointer;
  const click = (id: string | null, ctrl = false): void => {
    pointerDown!(pointer(0, 0, id, ctrl));
    pointerMove!(pointer(2, 1, id, ctrl));
    pointerUp!(pointer(2, 1, id, ctrl, false));
  };
  const box = (from: [number, number], to: [number, number], ctrl = false): void => {
    pointerDown!(pointer(...from, null, ctrl));
    pointerMove!(pointer(...to, null, ctrl));
    pointerUp!(pointer(...to, null, ctrl, false));
  };
  const selection = () => fake.easel.scene.selection.map((id) => blocks.indexOf(id));

  click(get(blocks[1]!).children[0]!);
  expect(selection()).toEqual([1]);
  click(get(blocks[0]!).children[0]!, true);
  expect(selection()).toEqual([1, 0]);
  // One of which only a piece was selected counts as selected.
  select(get(blocks[1]!).children[0]!, blocks[0]!);
  click(blocks[1]!, true);
  expect(selection()).toEqual([0]);
  click(null, true);
  expect(selection()).toEqual([0]);
  click(null);
  expect(selection()).toEqual([]);

  box([260, 10], [-10, -100]);
  expect(selection()).toEqual([0, 1]);
  box([520, -10], [480, -20], true);
  expect(selection()).toEqual([0, 1, 2]);
  box([100, -10], [180, -20]);
  expect(selection()).toEqual([]);
});
