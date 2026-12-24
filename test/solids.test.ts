import { describe, expect, it } from 'vitest';
import type { Axis, Box } from '../editor/boxes';
import type { Vec3 } from '../editor/easel';
import {
  cutShape,
  hasShape,
  nameOf,
  outsideOfShapes,
  shapeFrom,
  sideOf,
  solidShape,
  tagsOf,
  unitTriangles,
  type Shape,
  type Solid,
} from '../editor/solids';
import { meshOf, type Triangle } from '../editor/surfaces';

/** 3 m high and 2 m wide, on the ground. */
const tower: Box = { min: [-1, 0, -1], max: [1, 3, 1] };
const wall: Box = { min: [-2, 0, -0.25], max: [2, 3, 0.25] };
const box = (min: Vec3, max: Vec3): Solid => ({ box: { min, max }, round: null });
const round = (axis: Axis, min: Vec3, max: Vec3): Solid => ({ box: { min, max }, round: axis });
const cut = (shape: Shape, ...holes: Solid[]): Shape =>
  holes.reduce((rest, hole) => cutShape(rest, hole)!, shape);
/** A circle of 32 sides with a radius of 1. */
const CIRCLE = 16 * Math.sin((2 * Math.PI) / 32);

const cylinder = solidShape(tower, 1);
const pipe = cut(cylinder, round(1, [-0.5, 0, -0.5], [0.5, 3, 0.5]));

const outside = (...shapes: Shape[]): Triangle[] =>
  outsideOfShapes(shapes.map((shape) => ({ shape, slot: 0 })));
const enclosed = (triangles: readonly Triangle[]): number =>
  triangles.reduce((sum, { points: [[ax, ay, az], [bx, by, bz], [cx, cy, cz]] }) => {
    const volume = ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
    return sum + volume / 6;
  }, 0);
/** How many edges have no other triangle on their other side. */
const gaps = (triangles: readonly Triangle[]): number => {
  const edges = new Map<string, number>();
  const key = (point: Vec3): string => point.map((v) => Math.round(v * 1e5) + 0).join();
  for (const { points } of triangles) {
    points.forEach((a, i) => {
      const [from, to] = [key(a), key(points[(i + 1) % 3]!)];
      const [name, sign] = from < to ? [`${from} ${to}`, 1] : [`${to} ${from}`, -1];
      edges.set(name, (edges.get(name) ?? 0) + sign);
    });
  }
  return [...edges.values()].filter((count) => count !== 0).length;
};

describe('shapes', () => {
  it('makes a closed cylinder and pipe, facing out', () => {
    expect(enclosed(outside(cylinder))).toBeCloseTo(CIRCLE * 3);
    expect(enclosed(outside(pipe))).toBeCloseTo(CIRCLE * (1 - 0.25) * 3);
    expect(gaps(outside(cylinder))).toBe(0);
    expect(gaps(outside(pipe))).toBe(0);
  });

  it('stays closed after cuts from all sides, that cross and touch each other', () => {
    const shapes = [
      // A door, and a window that ends where the door does.
      cut(pipe, box([0, 0, -0.5], [1, 2, 0.5]), box([0, 2, -0.5], [1, 2.5, 0])),
      // Another pipe through it, thinner, as wide and wider than the hole.
      cut(pipe, round(0, [-1, 1, -0.25], [1, 1.5, 0.25])),
      cut(pipe, round(0, [0, 1, -0.5], [1, 2, 0.5]), round(2, [-0.5, 1, -1], [0.5, 2, 1])),
      cut(pipe, round(0, [0, 0.5, -0.75], [1, 2, 0.75])),
      // Not in the middle, and out over the edge.
      cut(cylinder, round(1, [0, 1, -0.5], [1, 3, 0.5]), round(1, [-1.5, 0, 0], [-0.5, 3, 1])),
      cut(solidShape(wall), round(2, [-0.5, 1, -0.25], [0.5, 2, 0.25])),
      cut(solidShape(wall), round(2, [-1, 1, 0], [0, 2, 0.25]), round(2, [0, 1, 0], [1, 2, 0.25])),
    ];
    for (const shape of shapes) {
      const triangles = outside(shape);
      expect(gaps(triangles)).toBe(0);
      expect(enclosed(triangles)).toBeGreaterThan(0.5);
      expect(gaps(unitTriangles(shape))).toBe(0);
    }
  });

  it('takes away as much as is in the hole', () => {
    const window = cut(solidShape(wall), round(2, [-0.5, 1, -0.25], [0.5, 2, 0.25]));
    expect(enclosed(outside(window))).toBeCloseTo(6 - CIRCLE * 0.25 * 0.5);
    // The order does not matter, nor where they overlap.
    const holes = [box([0, 1, -1], [1, 2, 1]), box([-1, 1.5, -1], [1, 2.5, 0])];
    const [a, b] = [cut(cylinder, ...holes), cut(cylinder, ...holes.toReversed())];
    expect(enclosed(outside(a))).toBeCloseTo(enclosed(outside(b)));
    expect(enclosed(outside(a))).toBeCloseTo(CIRCLE * (3 - 0.5 - 0.5 + 0.125));
  });

  it('is the same if a hole misses it, and nothing if all of it is in the hole', () => {
    expect(cutShape(cylinder, box([0.8, 0, 0.8], [1, 3, 1]))).toBe(cylinder);
    expect(cutShape(pipe, round(1, [-0.25, 0, -0.25], [0.25, 3, 0.25]))).toBe(pipe);
    expect(cutShape(cylinder, box([-2, -1, -2], [2, 4, 2]))).toBeNull();
    // The larger of two holes around each other is enough.
    const wide = cut(pipe, round(1, [-0.75, 0, -0.75], [0.75, 3, 0.75]));
    expect(wide.cuts).toHaveLength(1);
  });

  it('looks smooth on round sides, and flat on the others', () => {
    for (const { points, normals } of outside(pipe)) {
      const isEnd = points.every(([, y]) => y === points[0]![1]);
      expect(normals === undefined).toBe(isEnd);
      normals?.forEach(([x, y, z], i) => {
        const [px, , pz] = points[i]!;
        const radius = Math.hypot(px, pz);
        // Out on the outside, and to the middle on the inside.
        const sign = radius > 0.75 ? 1 : -1;
        expect([x, y, z].map((v) => v + 0)).toEqual([
          expect.closeTo((sign * px) / radius),
          0,
          expect.closeTo((sign * pz) / radius),
        ]);
      });
    }
  });

  it('has an image on round sides once in a piece, and once a metre when combined', () => {
    const range = (triangles: Triangle[], i: 0 | 1): number => {
      const values = triangles.flatMap(({ uvs }) => uvs?.map((uv) => uv[i]) ?? []);
      return Math.max(...values) - Math.min(...values);
    };
    expect([0, 1].map((i) => range(unitTriangles(cylinder), i as 0 | 1))).toEqual([1, 1]);
    expect([0, 1].map((i) => range(outside(cylinder), i as 0 | 1))).toEqual([6, 3]);
    const { mesh } = meshOf(unitTriangles(cylinder), 0.5);
    expect(Math.min(...Array.from(mesh.uvs!))).toBeGreaterThanOrEqual(-1e-9);
    expect(mesh.normals).toHaveLength(mesh.positions.length);
  });

  it('leaves out the sides where pieces touch', () => {
    // A column on a block, and a window with what is around it.
    const block = solidShape({ min: [-2, -1, -2], max: [2, 0, 2] });
    const both = outside(block, cylinder);
    expect(gaps(both)).toBe(0);
    expect(enclosed(both)).toBeCloseTo(16 + CIRCLE * 3);
    const level = both.filter(({ points }) => points.every(([, y]) => y === 0));
    expect(level.every(({ points }) => points.some(([x, , z]) => Math.hypot(x, z) > 0.99))).toBe(
      true,
    );
    const core: Box = { min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] };
    const parts = [
      cut(solidShape(core), round(2, core.min, core.max)),
      solidShape({ min: [0.5, 0, -0.5], max: [1.5, 1, 0.5] }),
    ];
    expect(gaps(outside(...parts))).toBe(0);
    expect(
      outside(...parts).some(({ points }) => points.every(([x, y]) => x === 0.5 && y !== 0.5)),
    ).toBe(false);
  });
});

describe('remembered shapes', () => {
  it('come back from the tags and box of a piece', () => {
    const shape = cut(pipe, box([0, 0, -0.5], [1, 2, 0.5]));
    const again = shapeFrom(tagsOf(shape), tower);
    expect(again.base).toEqual(shape.base);
    expect(again.cuts).toEqual(expect.arrayContaining([...shape.cuts]));
    expect(hasShape(tagsOf(shape))).toBe(true);
    expect(hasShape(['map-block', 'other'])).toBe(false);
    expect(shapeFrom(['other', 'map-cut nonsense'], wall)).toEqual(solidShape(wall));
  });

  it('share a mesh in all sizes, and only then', () => {
    const large = cut(
      solidShape({ min: [0, 0, 0], max: [4, 1, 4] }, 1),
      round(1, [1, 0, 1], [3, 1, 3]),
    );
    expect(nameOf(large)).toBe(nameOf(pipe));
    expect(nameOf(large)).toMatch(/^pieces\/Cylinder [\da-f]{14}$/);
    const thin = cut(cylinder, round(1, [-0.75, 0, -0.75], [0.75, 3, 0.75]));
    expect(nameOf(thin)).not.toBe(nameOf(pipe));
    expect(nameOf(cylinder)).toBe('Cylinder Piece');
  });
});

describe('where cuts start', () => {
  it('is at a flat side itself', () => {
    expect(sideOf(cylinder, [0.2, 3.00001, 0.1], 1, true)).toMatchObject({ side: 3, front: 3 });
    const notched = cut(cylinder, box([0, 2, -1], [1, 3, 1]));
    expect(sideOf(notched, [0.2, 2, 0.1], 1, true)).toMatchObject({ side: 2, front: 2 });
  });

  it('is outside of a round side, or in the middle of a hole', () => {
    const [x, z] = [0.9, 0.43];
    expect(sideOf(pipe, [x, 1, z], 0, true)).toMatchObject({ side: 0.9, front: 1 });
    expect(sideOf(pipe, [x / 2, 1, z / 2], 0, false)).toMatchObject({ side: 0.45, front: 0 });
    expect(sideOf(pipe, [-x / 2, 1, z / 2], 0, true)).toMatchObject({ side: -0.45, front: 0 });
  });
});
