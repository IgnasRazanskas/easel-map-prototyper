import type { MeshInstance } from 'playcanvas';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ToolPointer, Vec3 } from '../editor/easel';
import { activate } from '../editor/index';
import {
  DEFAULT_LOOK,
  PROTOTYPE,
  PROTOTYPE_LOOK,
  readLook,
  startAtBottom,
} from '../game/prototype';
import { setup } from '../game/index';
import { createFakeEasel } from './fake-easel';

let fake: ReturnType<typeof createFakeEasel>;
const start = (stored: object = {}): void => {
  fake = createFakeEasel(stored);
  activate(fake.easel);
};
beforeEach(() => start());

async function drag(tool: string, from: Vec3, to: Vec3): Promise<void> {
  const pointer = (point: Vec3, isDown: boolean) =>
    ({
      isDown,
      hit: () => null,
      onGround: () => point,
      onPlane: () => point,
    }) as unknown as ToolPointer;
  const { pointerDown, pointerMove, pointerUp } = fake.tools.get(tool)!;
  pointerDown!(pointer(from, true));
  pointerMove!(pointer(to, true));
  pointerUp!(pointer(to, false));
  await new Promise((resolve) => setTimeout(resolve));
}

const materials = (): unknown[] =>
  fake.easel.scene
    .objects()
    .flatMap(({ components }) =>
      components.filter(({ type }) => type === 'mesh-renderer').map((c) => c['materials']),
    );

it('gives everything that is made the same material, and writes it once', async () => {
  expect(fake.files.size).toBe(0);
  await drag('block', [0, 0, 0], [2, 0, 2]);
  expect(JSON.parse(fake.files.get(PROTOTYPE)!)).toMatchObject({ format: 'easel-material' });
  expect(JSON.parse(fake.files.get(PROTOTYPE_LOOK)!)).toEqual(DEFAULT_LOOK);
  fake.files.set(PROTOTYPE, 'changed by the user');
  await drag('cylinder', [5, 0, 0], [6, 0, 0]);
  await drag('slope', [0, 0, 0], [0, 3, 4]);
  await drag('stairs', [0, 0, 0], [0, 1, 4]);
  expect(materials().length).toBeGreaterThan(4);
  expect(materials().every((list) => JSON.stringify(list) === JSON.stringify([PROTOTYPE]))).toBe(
    true,
  );
  expect(fake.files.get(PROTOTYPE)).toBe('changed by the user');
});

it('keeps what the user chose before, except for the default from before it was there', async () => {
  start({ material: '' });
  await drag('block', [0, 0, 0], [2, 0, 2]);
  expect(materials()).toEqual([[PROTOTYPE]]);
  start({ material: '', knowsPrototype: true });
  await drag('block', [0, 0, 0], [2, 0, 2]);
  expect(materials()).toEqual([undefined]);
  start({ material: 'Brick.material.json' });
  await drag('block', [0, 0, 0], [2, 0, 2]);
  expect(materials()).toEqual([['Brick.material.json']]);
  expect(fake.files.size).toBe(0);
});

it('reads a look, also with mistakes in it', () => {
  expect(readLook({ lines: false, size: 0, numbers: 'yes', colors: 7 })).toEqual({
    lines: false,
    size: 0.05,
    numbers: true,
    colors: 1,
  });
  // One from before squares had a size.
  expect(readLook({ lines: true, numbers: true, colors: 0.3 }).size).toBe(1);
  expect(readLook({ size: 2.5 }).size).toBe(2.5);
  expect(readLook(null)).toEqual(DEFAULT_LOOK);
});

it('starts the squares of each block at its bottom, the same for all of its pieces', () => {
  const bottoms: Record<string, number> = {};
  /** What is drawn, from the height where each object starts. All are 1 m high. */
  const heights: Record<string, number> = { post: 2.5, lintel: 4.5, other: 0.70000001, plain: 3 };
  const meshesOf = (id: string) =>
    id in heights
      ? [
          {
            aabb: { center: { y: heights[id]! + 0.5 }, halfExtents: { y: 0.5 } },
            setParameter: (_: string, value: number) => (bottoms[id] = value),
          } as unknown as MeshInstance,
        ]
      : null;
  const mesh = { type: 'mesh-renderer', materials: [PROTOTYPE] };
  const objects = [
    { id: 'wall', parent: null, tags: ['map-block'], components: [] },
    { id: 'post', parent: 'wall', components: [mesh] },
    { id: 'lintel', parent: 'wall', components: [mesh] },
    { id: 'other', components: [mesh] },
    { id: 'plain', components: [{ type: 'mesh-renderer' }] },
  ];
  expect(startAtBottom(objects, meshesOf)).toBe(true);
  expect(bottoms).toEqual({ post: 2.5, lintel: 2.5, other: 0.7 });
  // Its mesh is not there yet.
  const loading = { id: 'loading', parent: 'wall', components: [mesh] };
  expect(startAtBottom([...objects, loading], meshesOf)).toBe(false);
});

it('draws the look in a game, as the project has it', async () => {
  const listeners = new Set<(asset: object) => void>();
  const assets = {
    on: (_: string, listener: () => void) => listeners.add(listener),
    off: (_: string, listener: () => void) => listeners.delete(listener),
  };
  const load = (name: string) => {
    const chunks = { glsl: new Map<string, string>(), wgsl: new Map<string, string>() };
    const looks: number[][] = [];
    const resource = {
      getShaderChunks: (language: 'glsl' | 'wgsl') => chunks[language],
      setParameter: (name: string, value: number[]) =>
        name === 'prototype_look' && looks.push(value),
      update: () => undefined,
    };
    listeners.forEach((listener) =>
      listener({ name, resource, getFileUrl: () => `/game/${name}?v=1` }),
    );
    return { chunks, looks };
  };
  const fetched = vi.fn(async (_url: string) =>
    Response.json({ lines: true, size: 2, numbers: false, colors: 0 }),
  );
  vi.stubGlobal('fetch', fetched);
  const stop = setup({ assets } as unknown as Parameters<typeof setup>[0], {
    onEntities: () => undefined,
  });
  expect(load('Other.material.json').looks).toEqual([]);
  const { chunks, looks } = load(PROTOTYPE);
  expect([chunks.glsl.has('diffusePS'), chunks.wgsl.has('diffusePS')]).toEqual([true, true]);
  await vi.waitFor(() => expect(looks).toHaveLength(2));
  expect(looks).toEqual([
    [1, 1, DEFAULT_LOOK.colors, 1],
    [1, 0, 0, 2],
  ]);
  expect(fetched).toHaveBeenCalledWith('/game/map-prototyper/Prototype.json?v=1');
  stop();
  expect(listeners.size).toBe(0);
  vi.unstubAllGlobals();
});
