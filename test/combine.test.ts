import { beforeEach, expect, it } from 'vitest';
import type { NewObject } from '../editor/easel';
import { activate } from '../editor/index';
import { createFakeEasel } from './fake-easel';

let fake: ReturnType<typeof createFakeEasel>;
beforeEach(() => {
  fake = createFakeEasel();
  activate(fake.easel);
});

const block = (
  name: string,
  material: string | null,
  more: Partial<NewObject> = {},
): NewObject => ({
  name,
  tags: ['map-block'],
  children: [
    {
      name: 'Piece',
      position: [0, 0.5, 0],
      components: [
        { type: 'mesh-renderer', mesh: 'builtin:cube', materials: [material] },
        { type: 'collider', friction: 0.9 },
      ],
    },
  ],
  ...more,
});

it('makes the empty parent of blocks one mesh, with a slot for each material', async () => {
  const { scene } = fake.easel;
  const lamp: NewObject = { name: 'Lamp', components: [{ type: 'light' }] };
  const second = block('B', 'Red.material.json', { position: [1, 0, 0] });
  const [house] = scene.create([
    {
      name: 'House: 1',
      children: [
        block('A', null),
        { ...second, children: [...second.children!, lamp] },
        block('C', null, { position: [5, 0, 0], rotation: [0, 45, 0] }),
      ],
    },
  ]);
  scene.select([house!]);
  await fake.commands.get('combine')!.run({ parent: null });

  const [{ path, mesh }] = fake.written as [(typeof fake.written)[0]];
  expect(path).toBe('map-prototyper/House 1.mesh.glb');
  // Without the sides where A and B touch: 5 of A and 6 of the one that is turned, and 5 of B.
  const slots = Array.from(mesh.slots!);
  expect([0, 1].map((slot) => slots.filter((other) => other === slot).length)).toEqual([22, 10]);
  expect(scene.get(house!)!.tags).toEqual(['map-block']);
  expect(scene.get(house!)!.components).toEqual([
    { type: 'mesh-renderer', mesh: path, materials: [null, 'Red.material.json'] },
    { type: 'collider', shape: 'triangle-mesh', friction: 0.9 },
  ]);
  // What the user put in a block stays.
  expect(scene.objects().map(({ name }) => name)).toEqual(['House: 1', 'B', 'Lamp']);
});

it('is static if everything in it was', async () => {
  const { scene } = fake.easel;
  for (const isStatic of [true, false]) {
    const own = { static: isStatic } as Partial<NewObject>;
    const children = [
      block('A', null, { static: true } as Partial<NewObject>),
      block('B', null, own),
    ];
    const [house] = scene.create([{ name: 'House', children }]);
    scene.select([house!]);
    await fake.commands.get('combine')!.run({ parent: null });
    expect(scene.get(house!)).toMatchObject({ children: [], static: isStatic });
  }
});

it('puts several blocks in the last one that was selected, and keeps where they are', async () => {
  const { scene } = fake.easel;
  const ids = scene.create([
    block('A', null),
    block('B', null, { position: [1, 0, 0], scale: [1, 2, 1] }),
  ]);
  scene.select(ids);
  await fake.commands.get('combine')!.run({ parent: null });
  expect(scene.objects().map(({ id }) => id)).toEqual([ids[1]]);
  expect(scene.get(ids[1]!)).toMatchObject({ position: [1, 0, 0], scale: [1, 2, 1] });
  // A from -1.5 to -0.5 and B from -0.5 to 0.5, 1 m and 2 m high, in the space of B.
  const { positions } = fake.written[0]!.mesh;
  const along = (axis: number): number[] => Array.from(positions).filter((_, i) => i % 3 === axis);
  expect([Math.min(...along(0)), Math.max(...along(0))]).toEqual([-1.5, 0.5]);
  expect([Math.min(...along(1)), Math.max(...along(1))]).toEqual([0, 1]);
  expect(fake.commands.get('combine')!.enabled!()).toBe(false);
});
