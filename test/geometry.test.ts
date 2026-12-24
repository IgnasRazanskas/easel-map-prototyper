import { describe, expect, it } from 'vitest';
import {
  boundsOf,
  boxAround,
  cellRange,
  edgesOf,
  lineFrom,
  mainAxis,
  overlaps,
  sizeOf,
  subtract,
  type Box,
} from '../editor/boxes';
import { circleRange, deeper, holeOf, type Cut } from '../editor/cuts';
import { planClimb, slopeBox, slopeLines, stepsOf, turnOf, widthOf } from '../editor/climbs';
import {
  isLevel,
  levelEdge,
  meshOf,
  outsideOf,
  unitSlope,
  type Triangle,
} from '../editor/surfaces';

const wall: Box = { min: [-2, 0, -0.25], max: [2, 3, 0.25] };
const volume = (boxes: readonly Box[]): number =>
  boxes.reduce((sum, box) => sum + sizeOf(box).reduce((a, b) => a * b), 0);

describe('boxes', () => {
  it('leaves two posts and a lintel around a door', () => {
    const door: Box = { min: [-0.5, 0, -0.25], max: [0.5, 2, 0.25] };
    expect(subtract(wall, door)).toEqual([
      { min: [-2, 0, -0.25], max: [-0.5, 3, 0.25] },
      { min: [0.5, 0, -0.25], max: [2, 3, 0.25] },
      { min: [-0.5, 2, -0.25], max: [0.5, 3, 0.25] },
    ]);
  });

  it('keeps everything around a hole, without overlaps', () => {
    const hole: Box = { min: [-0.5, 1, -0.1], max: [0.5, 2, 0.1] };
    const parts = subtract(wall, hole);
    expect(parts).toHaveLength(6);
    expect(volume(parts)).toBeCloseTo(volume([wall]) - volume([hole]));
    expect(boundsOf(parts)).toEqual(wall);
    for (const [i, a] of parts.entries()) {
      expect(overlaps(a, hole)).toBe(false);
      for (const b of parts.slice(i + 1)) expect(overlaps(a, b)).toBe(false);
    }
  });

  it('leaves a box that the hole only touches, and nothing of one inside it', () => {
    const beside: Box = { min: [2, 0, -1], max: [4, 3, 1] };
    expect(subtract(wall, beside)).toEqual([wall]);
    expect(subtract(wall, boxAround([0, 0, 0], [10, 10, 10]))).toEqual([]);
  });

  it('finds the cells between two places, in both directions', () => {
    expect(cellRange(0.6, 1.2, 0.5)).toEqual([0.5, 1.5]);
    expect(cellRange(1.2, 0.6, 0.5)).toEqual([0.5, 1.5]);
    expect(cellRange(-0.1, -0.1, 0.5)).toEqual([-0.5, 0]);
    expect(cellRange(0.1, 0.1, 0.5, -0.25)).toEqual([-0.25, 0.25]);
    expect(cellRange(0.3, 0.3, 0.1)).toEqual([0.3, 0.4]);
  });

  it('goes from line to line of the grid', () => {
    expect(lineFrom(3, 1, 0.5)).toBe(3.5);
    expect(lineFrom(3, -2, 0.5)).toBe(2);
    expect(lineFrom(2.7, 1, 0.5)).toBe(3);
    expect(lineFrom(2.7, -1, 0.5)).toBe(2.5);
    expect(lineFrom(0.3, 1, 0.1)).toBe(0.4);
  });

  it('knows the edges of a box and the axis of a side', () => {
    expect(edgesOf(wall)).toHaveLength(12);
    expect(mainAxis([0.1, -0.9, 0.2])).toBe(1);
    expect(mainAxis([0, 0.1, -1])).toBe(2);
  });
});

/** The size of all triangles together. */
const area = (triangles: readonly Triangle[]): number =>
  triangles.reduce((sum, { points: [a, b, c] }) => {
    const [ux, uy, uz] = b.map((value, i) => value - a[i]!) as [number, number, number];
    const [vx, vy, vz] = c.map((value, i) => value - a[i]!) as [number, number, number];
    return sum + Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }, 0);
/** What closed triangles enclose. Negative if they face inwards. */
const enclosed = (triangles: readonly Triangle[]): number =>
  triangles.reduce((sum, { points: [[ax, ay, az], [bx, by, bz], [cx, cy, cz]] }) => {
    const volume = ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
    return sum + volume / 6;
  }, 0);
const outside = (...boxes: Box[]): Triangle[] => outsideOf(boxes.map((box) => ({ box, slot: 0 })));

describe('cutouts', () => {
  /** Four steps towards +X, each 0.2 high and 0.5 deep, and 2 wide. */
  const stairs = [1, 2, 3, 4].map((i): Box => ({
    min: [(i - 1) * 0.5, 0, -1],
    max: [i * 0.5, i * 0.2, 1],
  }));
  const cutAt = (side: Partial<Cut>, start: Cut['start'], end = start): Cut => {
    return { boxes: stairs, axis: 1, isAtMax: true, side: 0, start, end, ...side };
  };

  it('starts on the step under the mouse, not at the top of the stairs', () => {
    const cut = cutAt({ side: 0.4 }, [0.7, 0.4, 0.1]);
    expect(holeOf(cut, 0.5, 0)).toEqual({ min: [0.5, 0, 0], max: [1, 0.4, 0.5] });
    expect(holeOf(cut, 0.5, 0.1)).toEqual({ min: [0.5, 0.3, 0], max: [1, 0.4, 0.5] });
  });

  it('starts on the front of a step, and goes to the back', () => {
    const cut = cutAt({ axis: 0, isAtMax: false, side: 0.5 }, [0.5, 0.3, 0.1]);
    expect(holeOf(cut, 0.2, 0)).toEqual({ min: [0.5, 0.2, 0], max: [2, 0.4, 0.2] });
    expect(holeOf(cut, 0.2, 0.3)).toEqual({ min: [0.5, 0.2, 0], max: [0.8, 0.4, 0.2] });
  });

  it('is not higher than the steps that it cuts from the side', () => {
    const cut = cutAt({ axis: 2, side: 1 }, [0.1, 0.1, 1], [0.7, 0.1, 1]);
    expect(holeOf(cut, 0.5, 0)).toEqual({ min: [0, 0, -1], max: [1, 0.4, 1] });
  });

  it('goes through a wall, and is not deeper than it', () => {
    const cut = {
      ...cutAt({ axis: 2, side: wall.max[2] }, [0.1, 1.1, wall.max[2]]),
      boxes: [wall],
    };
    const through = holeOf(cut, 0.5, 0)!;
    expect([through.min[2], through.max[2]]).toEqual([wall.min[2], wall.max[2]]);
    expect(holeOf(cut, 0.5, 9)).toEqual(through);
  });
});

describe('round cutouts', () => {
  const block: Box = { min: [0, 0, 0], max: [2, 1, 2] };
  const onTop = (start: Cut['start'], end = start): Cut => {
    return { boxes: [block], axis: 1, isAtMax: true, side: 1, isRound: true, start, end };
  };

  it('are dragged from the middle, one or more cells wide', () => {
    const axes = [0, 2] as const;
    expect(circleRange([0.4, 0, 0.8], [0.4, 0, 0.8], axes, 0.5)).toEqual([
      [0.25, 0.75],
      [0.5, 1],
    ]);
    expect(circleRange([0.5, 0, 0.5], [1.3, 0, 0.5], axes, 0.5)).toEqual([
      [-0.25, 1.25],
      [-0.25, 1.25],
    ]);
  });

  it('snap to the middle of what they are in, also if the grid does not', () => {
    const cut = {
      ...onTop([0.95, 1, 1.1]),
      boxes: [{ min: block.min, max: [2.1, 1, 2.1] }],
    } as Cut;
    expect(holeOf(cut, 0.5, 0)).toEqual({ min: [0.8, 0, 0.8], max: [1.3, 1, 1.3] });
  });

  it('stay round where they stick out, and go as deep as others', () => {
    expect(holeOf(onTop([0, 1, 0], [0.5, 1, 0]), 0.5, 0.3)).toEqual({
      min: [-0.5, 0.7, -0.5],
      max: [0.5, 1, 0.5],
    });
  });

  it('take away what is in front of a round side, and count the depth from the side', () => {
    const cut: Cut = { ...onTop([0.2, 0.5, 0.6]), axis: 0, isAtMax: false, side: 0.2, front: 0 };
    expect(holeOf(cut, 0.5, 0.3)).toMatchObject({ min: [0, 0.25, 0.25], max: [0.5, 0.75, 0.75] });
    expect(deeper(cut, 0.5, 0, -1)).toBe(1.7);
  });
});

describe('the depth of cutouts', () => {
  /** On a wall that is 0.45 thick. */
  const cut: Cut = {
    boxes: [{ min: [0, 0, 0], max: [2, 3, 0.45] }],
    axis: 2,
    isAtMax: false,
    side: 0,
    start: [1.1, 1.1, 0],
    end: [1.1, 1.1, 0],
  };
  const turn = (depth: number, steps: number): number => deeper(cut, 0.5, depth, steps);

  it('gets less from the other side on, down to one step', () => {
    expect(turn(0, -1)).toBe(0.4);
    expect(turn(0.4, -1)).toBe(0.3);
    expect(turn(0.3, -9)).toBe(0.1);
    // A depth from a thicker block counts from the other side of this one.
    expect(turn(2, -1)).toBe(0.4);
  });

  it('goes through again when it reaches the other side', () => {
    expect(turn(0.1, 2)).toBe(0.3);
    expect(turn(0.4, 1)).toBe(0);
    expect(turn(0, 1)).toBe(0);
  });
});

describe('stairs and slopes', () => {
  /** A platform of two blocks next to each other, 3 m high, from 2 to 8 on X and -3 to 3 on Z. */
  const levels = outside(
    { min: [2, 0, -3], max: [5, 3, 3] },
    { min: [5, 0, -3], max: [8, 3, 3] },
  ).filter(isLevel);
  const sizes = { width: 2, grid: 0.5 };

  it('finds the edge of a surface, also over several objects', () => {
    expect(levelEdge(levels, [6, 3, 0.2], 0, -1)).toBeCloseTo(2);
    expect(levelEdge(levels, [4, 3, 0.2], 0, 1)).toBeCloseTo(8);
    expect(levelEdge(levels, [4, 3, 0.2], 2, 1)).toBeCloseTo(3);
    expect(levelEdge(levels, [4, 0, 0.2], 2, 1)).toBeCloseTo(0.2);
  });

  it('goes to the edge that the lower surface is in front of, in both directions', () => {
    const up = planClimb([-2.1, 0, 0], [6, 3, 0.1], levels, sizes)!;
    expect(up).toEqual({ axis: 0, sign: 1, from: -2, to: 2, low: 0, high: 3, sides: [-1, 1] });
    expect(planClimb([6, 3, 0.1], [-2.1, 0, 0], levels, sizes)).toEqual(up);
    // Farther along X, but only in front of the edge on Z.
    const beside = planClimb([3, 0, 5], [7.5, 3, 2], levels, sizes);
    expect(beside).toMatchObject({ axis: 2, sign: -1, from: 5, to: 3 });
    expect(planClimb([-2, 0, 0], [-4, 0, 0], levels, sizes)).toBeNull();
  });

  it('is as wide as the drag goes to the side, or as the setting if it is straight', () => {
    // From above, diagonally down.
    const down = planClimb([4, 3, -1.8], [-1, 0, 1.2], levels, sizes)!;
    expect(down).toMatchObject({ axis: 0, sign: 1, to: 2, sides: [-2, 1.5] });
    expect(widthOf(down)).toBe(3.5);
    expect(planClimb([-1, 0, 1.2], [4, 3, -1.8], levels, sizes)).toEqual(down);
    expect(planClimb([4, 3, 0.1], [-1, 0, 0.5], levels, sizes)!.sides).toEqual([-1, 1]);
  });

  it('makes steps that end level with the higher surface', () => {
    const climb = planClimb([-2, 0, 0], [3, 3, 0], levels, sizes)!;
    const steps = stepsOf(climb, { height: 0.4, depth: 0.5, solid: true });
    expect(steps).toHaveLength(8);
    expect(steps[0]).toEqual({ min: [-2, 0, -1], max: [-1.5, 0.375, 1] });
    expect(steps.at(-1)).toEqual({ min: [1.5, 0, -1], max: [2, 3, 1] });
    const open = stepsOf(climb, { height: 0.4, depth: 0.5, solid: false });
    expect(open.at(-1)).toEqual({ min: [1.5, 2.625, -1], max: [2, 3, 1] });
    expect(stepsOf(climb, { height: 0.2, depth: 0.3, solid: true })).toHaveLength(15);
  });

  it('puts a slope between the pressed point and the edge', () => {
    const climb = planClimb([3, 0, 5], [4, 3, 1], levels, sizes)!;
    expect(slopeBox(climb)).toEqual({ min: [3, 0, 3], max: [4.5, 3, 5] });
    expect(turnOf(climb)).toBe(180);
    const lines = slopeLines(slopeBox(climb)!, climb);
    expect(lines).toHaveLength(9);
    // It is high at the platform.
    expect(
      lines
        .flat()
        .filter(([, y]) => y === 3)
        .every(([, , z]) => z === 3),
    ).toBe(true);
    // Below the platform there is no place for it.
    expect(slopeBox(planClimb([4, 0, 0], [4, 3, 1], levels, sizes)!)).toBeNull();
  });
});

describe('combined meshes', () => {
  it('has only the outside of boxes, facing out', () => {
    const door: Box = { min: [-0.5, 0, -0.25], max: [0.5, 2, 0.25] };
    const parts = subtract(wall, door);
    const triangles = outside(...parts);
    expect(enclosed(triangles)).toBeCloseTo(volume(parts));
    // The front and back, top, bottom, ends, and the inside of the door.
    expect(area(triangles)).toBeCloseTo(2 * 10 + 2 + 1.5 + 3 + 2.5);
    expect(outside(wall)).toHaveLength(12);
  });

  it('joins what is only cut in the middle, and sides that overlap', () => {
    const [left, right]: Box[] = [
      { min: [-2, 0, -0.25], max: [0, 3, 0.25] },
      { min: [0.00005, 0, -0.25], max: [2, 3, 0.25] },
    ];
    expect(outside(left!, right!)).toHaveLength(12);
    expect(outside(wall, left!, wall)).toHaveLength(12);
  });

  it('keeps sides of other materials apart, and counts only slots that are seen', () => {
    const triangles = outsideOf([
      { box: { min: [0, 0, 0], max: [1, 1, 1] }, slot: 0 },
      { box: { min: [1, 0, 0], max: [2, 1, 1] }, slot: 2 },
      { box: { min: [0.2, 0.2, 0.2], max: [0.8, 0.8, 0.8] }, slot: 1 },
    ]);
    expect(triangles).toHaveLength(20);
    const { mesh, slots } = meshOf(triangles);
    expect(slots).toEqual([0, 2]);
    expect(new Set(Array.from(mesh.slots!))).toEqual(new Set([0, 1]));
  });

  it('repeats images once a metre, upright and not mirrored', () => {
    const { mesh } = meshOf(outside(wall).filter(({ points }) => points.every((p) => p[2] > 0)));
    const corners = Array.from({ length: 6 }, (_, i) => ({
      x: mesh.positions[i * 3],
      y: mesh.positions[i * 3 + 1]!,
      uv: [mesh.uvs![i * 2], mesh.uvs![i * 2 + 1]! + 0],
    }));
    for (const { x, y, uv } of corners) expect(uv).toEqual([x, 0 - y]);
  });

  it('makes a closed slope', () => {
    expect(enclosed(unitSlope())).toBeCloseTo(0.5);
    expect(area(unitSlope())).toBeCloseTo(1 + 1 + Math.SQRT2 + 1);
  });
});
