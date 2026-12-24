import { boundsOf, edgesOf, overlaps, round as rounded, type Axis, type Box } from './boxes';
import type { Vec3 } from './easel';
import { crossOf, dotOf, outsideOf, type SlotBox, type Triangle } from './surfaces';

/** A box, or the cylinder that fits in it. */
export interface Solid {
  box: Box;
  /** The axis along which a cylinder goes, or null for a box. */
  round: Axis | null;
}

/** What a piece of a block looks like: a solid without its cuts, which can stick out of it. */
export interface Shape {
  base: Solid;
  cuts: readonly Solid[];
}

export interface SlotShape {
  shape: Shape;
  slot: number;
}

/** The sides of a cylinder. It touches its box with a corner on each of the four sides. */
const SIDES = 32;
/** Closer to a plane than this is on it. */
const NEAR = 1e-6;
const CUT = 'map-cut';
/** Marks the pieces that are cylinders, or were before they were cut. */
const CYLINDER = 'map-cylinder';

export const isPlainBox = ({ base, cuts }: Shape): boolean =>
  base.round === null && cuts.length === 0;

/** A cylinder or box without cuts. */
export function solidShape(box: Box, round: Axis | null = null): Shape {
  return { base: { box, round }, cuts: [] };
}

// --- Cutting ----------------------------------------------------------------------------------------

/**
 * A shape without what is in the hole.
 * @returns The same shape if the hole misses it, and null if nothing is left.
 */
export function cutShape(shape: Shape, hole: Solid): Shape | null {
  const { base } = shape;
  if (!overlaps(base.box, hole.box)) return shape;
  const cut = clip(hole, base.box);
  const cuts = [...shape.cuts.filter((other) => !contains(cut, other)), cut];
  const tiny = spanOf(base.box).reduce((a, b) => a * b) * 1e-6;
  const left = volumeOf({ base, cuts });
  if (left < tiny) return null;
  return volumeOf(shape) - left < tiny ? shape : { base, cuts };
}

/** A hole without the parts that stick out, as far as that does not change its shape. */
function clip({ box, round }: Solid, { min, max }: Box): Solid {
  const isClipped = (axis: number): boolean => round === null || round === axis;
  return {
    box: {
      min: box.min.map((v, i) => (isClipped(i) ? Math.max(v, min[i]!) : v)) as Vec3,
      max: box.max.map((v, i) => (isClipped(i) ? Math.min(v, max[i]!) : v)) as Vec3,
    },
    round,
  };
}

/** Whether one is surely all inside the other. */
function contains(outer: Solid, inner: Solid): boolean {
  const isAround = [0, 1, 2].every(
    (i) => outer.box.min[i]! <= inner.box.min[i]! && outer.box.max[i]! >= inner.box.max[i]!,
  );
  if (!isAround || outer.round === null) return isAround;
  const [a, b] = [middleOf(outer.box), middleOf(inner.box)];
  return (
    outer.round === inner.round &&
    a.every((v, i) => i === outer.round || Math.abs(v - b[i]!) < NEAR)
  );
}

/** Where a cut starts, for a place on the outside of a shape. */
export interface Side {
  axis: Axis;
  /** Whether it goes towards lower values. */
  isAtMax: boolean;
  /** Where the place is on the axis. The depth counts from here. */
  side: number;
  /** Where the hole starts. On a round side that is farther out, so that nothing is left before it. */
  front: number;
}

/** @param point On the outside of the shape, which faces the end of the axis that `isAtMax` tells. */
export function sideOf(
  { base, cuts }: Shape,
  point: Readonly<Vec3>,
  axis: Axis,
  isAtMax: boolean,
): Side {
  const isFlat = ({ round }: Solid): boolean => round === null || round === axis;
  const level = [base, ...cuts]
    .filter(isFlat)
    .flatMap(({ box }) => [box.min[axis], box.max[axis]])
    .find((value) => Math.abs(value - point[axis]) < 1e-3);
  if (level !== undefined) return { axis, isAtMax, side: level, front: level };
  const side = rounded(point[axis]);
  // On the inside of a round hole, only the wall that is pointed at is cut.
  const hole = cuts.find((cut) => !isFlat(cut) && isOnRoundSide(cut, point));
  if (hole) return { axis, isAtMax, side, front: middleOf(hole.box)[axis] };
  const front = isFlat(base) ? side : (isAtMax ? base.box.max : base.box.min)[axis];
  return { axis, isAtMax, side, front };
}

function isOnRoundSide({ box, round }: Solid, point: Readonly<Vec3>): boolean {
  const [center, size] = [middleOf(box), spanOf(box)];
  const [u, v] = [0, 1, 2]
    .filter((i) => i !== round)
    .map((i) => (point[i]! - center[i]!) / (size[i]! / 2)) as [number, number];
  // The sides are flat, so between their corners they are a little nearer to the middle.
  return Math.abs(Math.hypot(u, v) - 1) < 0.01;
}

/** The lines around a solid, for a preview. */
export function linesOf({ box, round }: Solid): [Vec3, Vec3][] {
  if (round === null) return edgesOf(box);
  const [low, high] = ringsOf(box, round);
  return low.flatMap((point, i): [Vec3, Vec3][] => {
    const next = (i + 1) % SIDES;
    const ends: [Vec3, Vec3][] = [
      [point, low[next]!],
      [high[i]!, high[next]!],
    ];
    return i % (SIDES / 4) === 0 ? [...ends, [point, high[i]!]] : ends;
  });
}

// --- Remembering ------------------------------------------------------------------------------------

/** Shapes of the same form in another size have the same unit shape, in a box of 1 × 1 × 1. */
export function unitOf({ base, cuts }: Shape): Shape {
  const [center, size] = [middleOf(base.box), spanOf(base.box)];
  const unit = (point: Vec3): Vec3 =>
    point.map((v, i) => Math.round(((v - center[i]!) / size[i]!) * 1e7) / 1e7) as Vec3;
  return {
    base: { box: { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] }, round: base.round },
    cuts: cuts.map(({ box, round }) => ({
      box: { min: unit(box.min), max: unit(box.max) },
      round,
    })),
  };
}

/** The tags from which `shapeFrom` makes the shape again, together with the box of the piece. */
export function tagsOf(shape: Shape): string[] {
  const cuts = unitOf(shape).cuts.map(({ box, round }) => {
    const numbers = [...box.min, ...box.max].map((value) => value + 0);
    return [CUT, round === null ? 'box' : 'xyz'[round], ...numbers].join(' ');
  });
  return [...(shape.base.round === null ? [] : [CYLINDER]), ...cuts.sort()];
}

/** Whether these are tags of a piece that is not just a box. */
export function hasShape(tags: readonly string[]): boolean {
  return tags.some(isShapeTag);
}

/** Whether `tagsOf` made this tag, and not the user. */
export function isShapeTag(tag: string): boolean {
  return tag === CYLINDER || tag.startsWith(`${CUT} `);
}

export function shapeFrom(tags: readonly string[], box: Box): Shape {
  const [center, size] = [middleOf(box), spanOf(box)];
  const cuts = tags.flatMap((tag): Solid[] => {
    const [name, form, ...rest] = tag.split(' ');
    const numbers = rest.map(Number);
    if (name !== CUT || numbers.length !== 6 || !numbers.every(Number.isFinite)) return [];
    const point = (from: number): Vec3 =>
      [0, 1, 2].map((i) => center[i]! + numbers[from + i]! * size[i]!) as Vec3;
    const [min, max] = [point(0), point(3)];
    const round = 'xyz'.indexOf(form!);
    // boundsOf rounds, so that sides in the same place stay exactly there.
    return [{ box: boundsOf([{ min, max }]), round: round < 0 ? null : (round as Axis) }];
  });
  return { base: { box, round: tags.includes(CYLINDER) ? 1 : null }, cuts };
}

/** The name of the mesh of a unit shape, which is the same for all shapes of the same form. */
export function nameOf(shape: Shape): string {
  const tags = tagsOf(shape);
  const kind = shape.base.round === null ? 'Block' : 'Cylinder';
  return shape.cuts.length === 0 ? `${kind} Piece` : `pieces/${kind} ${hashOf(tags.join())}`;
}

/** 53 bits that are different for different texts (cyrb53). */
function hashOf(text: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (const char of text) {
    const code = char.codePointAt(0)!;
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(16).padStart(14, '0');
}

// --- Surfaces ---------------------------------------------------------------------------------------

interface Corner {
  point: Vec3;
  /** Only on round sides, which look smooth. */
  normal?: Vec3;
  uv?: [number, number];
}

/** Flat and convex. Its corners go counterclockwise, seen from its front. */
interface Face {
  corners: Corner[];
  slot: number;
}

interface Plane {
  normal: Vec3;
  distance: number;
}

/** The triangles of a unit shape, on which an image goes around a cylinder once. */
export function unitTriangles(shape: Shape): Triangle[] {
  return trianglesFrom(facesOf(unitOf(shape), 0, () => 1)).map(({ uvs, ...triangle }) => ({
    ...triangle,
    // From one end to the other, and not from the middle.
    ...(uvs ? { uvs: uvs.map(([u, v]) => [u, v + 0.5]) as Triangle['uvs'] & {} } : {}),
  }));
}

/**
 * The outside of shapes, without the sides where they touch. Images on round sides repeat about once
 * a metre, as often as fits without a seam.
 */
export function outsideOfShapes(shapes: readonly SlotShape[]): Triangle[] {
  const boxes = shapes.filter(({ shape }) => isPlainBox(shape));
  const others = shapes.filter(({ shape }) => !isPlainBox(shape));
  const outside = outsideOf(
    boxes.map(({ shape, slot }): SlotBox => ({ box: shape.base.box, slot })),
  );
  if (others.length === 0) return outside;
  const metres = (around: number): number => Math.max(1, Math.round(around));
  return trianglesFrom(
    withoutContacts([
      ...outside.map(({ points, slot }) => ({ corners: points.map((point) => ({ point })), slot })),
      ...others.flatMap(({ shape, slot }) => facesOf(shape, slot, metres)),
    ]),
  );
}

/**
 * The faces of a shape: those of its base outside of all cuts, and those of the cuts inside the base
 * and outside of the other cuts, turned around.
 * @param repeats How often an image repeats around a circle of a length.
 */
function facesOf({ base, cuts }: Shape, slot: number, repeats: (around: number) => number): Face[] {
  const planes = cuts.map((cut) => sidesOf(cut, repeats).map(planeOf));
  const faces = sidesOf(base, repeats).flatMap((side) =>
    planes.reduce(
      // Where a cut ends on a side of the base, it opens it.
      (parts, cut) => parts.flatMap((part) => carve(part, cut, { along: true, against: false })),
      [side],
    ),
  );
  const outer = sidesOf(base, repeats).map(planeOf);
  cuts.forEach((cut, i) => {
    for (const side of sidesOf(cut, repeats)) {
      const inside = keepInside(side, outer);
      if (!inside) continue;
      const parts = planes.reduce(
        (rest, other, j) => {
          if (j === i) return rest;
          // Where two cuts end on the same plane only one has the side, and none between them.
          const where = { along: j < i, against: true };
          return rest.flatMap((part) => carve(part, other, where));
        },
        [inside],
      );
      faces.push(...parts.map(turnAround));
    }
  });
  return faces.map((corners) => ({ corners, slot }));
}

function turnAround(corners: Corner[]): Corner[] {
  return corners.toReversed().map(({ point, normal, uv }) => ({
    point,
    // Images are not mirrored on the inside.
    ...(normal && uv ? { normal: scaled(normal, -1), uv: [-uv[0], uv[1]] } : {}),
  }));
}

/** The sides of a solid, facing out. */
function sidesOf({ box, round }: Solid, repeats: (around: number) => number): Corner[][] {
  if (round === null) {
    return ([0, 1, 2] as const).flatMap((axis) => {
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3] as [Axis, Axis];
      const corner = (end: Vec3, atU: Vec3, atV: Vec3): Corner => {
        const point: Vec3 = [...end];
        point[u] = atU[u];
        point[v] = atV[v];
        return { point };
      };
      const { min, max } = box;
      const ring = (end: Vec3): Corner[] => [
        corner(end, min, min),
        corner(end, max, min),
        corner(end, max, max),
        corner(end, min, max),
      ];
      return [ring(max), ring(min).reverse()];
    });
  }
  const [low, high] = ringsOf(box, round);
  const [center, size] = [middleOf(box), spanOf(box)];
  const [u, v] = [(round + 1) % 3, (round + 2) % 3] as [Axis, Axis];
  const times = repeats((Math.PI * (size[u] + size[v])) / 2);
  const corner = (point: Vec3, turn: number): Corner => {
    const normal: Vec3 = [0, 0, 0];
    normal[u] = (point[u] - center[u]) / size[u] ** 2;
    normal[v] = (point[v] - center[v]) / size[v] ** 2;
    const length = Math.hypot(...normal);
    return {
      point,
      normal: scaled(normal, 1 / length),
      uv: [(turn / SIDES) * times, -point[round]],
    };
  };
  const around = low.map((_, i) => {
    const next = (i + 1) % SIDES;
    return [
      corner(low[i]!, i),
      corner(low[next]!, i + 1),
      corner(high[next]!, i + 1),
      corner(high[i]!, i),
    ];
  });
  const end = (ring: Vec3[]): Corner[] => ring.map((point) => ({ point }));
  return [...around, end(high), end(low.toReversed())];
}

/** The corners at both ends of a cylinder, counterclockwise seen from its high end. */
function ringsOf(box: Box, axis: Axis): [Vec3[], Vec3[]] {
  const [center, size] = [middleOf(box), spanOf(box)];
  const [u, v] = [(axis + 1) % 3, (axis + 2) % 3] as [Axis, Axis];
  const ring = (end: number): Vec3[] =>
    Array.from({ length: SIDES }, (_, i) => {
      const angle = (i / SIDES) * 2 * Math.PI;
      const point: Vec3 = [end, end, end];
      point[u] = center[u] + (Math.cos(angle) * size[u]) / 2;
      point[v] = center[v] + (Math.sin(angle) * size[v]) / 2;
      return point;
    });
  return [ring(box.min[axis]), ring(box.max[axis])];
}

function planeOf(corners: readonly Corner[]): Plane {
  // Every corner takes part, because three next to each other can be almost in line.
  const normal: Vec3 = [0, 0, 0];
  corners.forEach(({ point: a }, i) => {
    const { point: b } = corners[(i + 1) % corners.length]!;
    normal[0] += (a[1] - b[1]) * (a[2] + b[2]);
    normal[1] += (a[2] - b[2]) * (a[0] + b[0]);
    normal[2] += (a[0] - b[0]) * (a[1] + b[1]);
  });
  const unit = scaled(normal, 1 / (Math.hypot(...normal) || 1));
  return { normal: unit, distance: dotOf(unit, corners[0]!.point) };
}

/** The parts of a face in front of a plane and behind it. Null for a part that is not there. */
function split(corners: Corner[], { normal, distance }: Plane): [Corner[] | null, Corner[] | null] {
  const heights = corners.map(({ point }) => dotOf(normal, point) - distance);
  if (!heights.some((height) => height > NEAR)) return [null, corners];
  if (!heights.some((height) => height < -NEAR)) return [corners, null];
  const [front, back]: [Corner[], Corner[]] = [[], []];
  corners.forEach((a, i) => {
    const [from, to] = [heights[i]!, heights[(i + 1) % corners.length]!];
    if (from >= -NEAR) front.push(a);
    if (from <= NEAR) back.push(a);
    if ((from > NEAR && to < -NEAR) || (from < -NEAR && to > NEAR)) {
      const between = mix(a, corners[(i + 1) % corners.length]!, from / (from - to));
      front.push(between);
      back.push(between);
    }
  });
  return [front, back];
}

function isOn(corners: readonly Corner[], { normal, distance }: Plane): boolean {
  return corners.every(({ point }) => Math.abs(dotOf(normal, point) - distance) <= NEAR);
}

/**
 * The parts of a face that are outside of a convex solid.
 * @param counts Whether a side of the solid in the same plane covers it, if it faces the same way
 *   and if it faces the other way.
 */
function carve(
  corners: Corner[],
  solid: readonly Plane[],
  counts: { along: boolean; against: boolean },
): Corner[][] {
  const { normal } = planeOf(corners);
  const across: Plane[] = [];
  for (const plane of solid) {
    if (!isOn(corners, plane)) across.push(plane);
    else if (!(dotOf(normal, plane.normal) > 0 ? counts.along : counts.against)) return [corners];
  }
  const inside = keepInside(corners, across);
  if (!inside) return [corners];
  // Splitting along the planes that are not at the edge of the hole would only make more faces.
  const edges = across.filter(
    (plane) => inside.filter((corner) => isOn([corner], plane)).length > 1,
  );
  const parts: Corner[][] = [];
  let rest = corners;
  for (const plane of edges) {
    const [front, back] = split(rest, plane);
    if (front) parts.push(front);
    if (!back) break;
    rest = back;
  }
  return parts;
}

/** The part of a face inside a convex solid. Null if there is none, or only on its outside. */
function keepInside(corners: Corner[], solid: readonly Plane[]): Corner[] | null {
  let rest = corners;
  for (const plane of solid) {
    if (isOn(corners, plane)) return null;
    const back = split(rest, plane)[1];
    if (!back) return null;
    rest = back;
  }
  return areaOf(rest) < 1e-10 ? null : rest;
}

function areaOf(corners: readonly Corner[]): number {
  const [{ point: a }, ...rest] = corners as [Corner, ...Corner[]];
  return rest.slice(1).reduce((sum, { point: c }, i) => {
    return sum + Math.hypot(...crossOf(minus(rest[i]!.point, a), minus(c, a))) / 2;
  }, 0);
}

function volumeOf(shape: Shape): number {
  return facesOf(shape, 0, () => 1).reduce((sum, { corners }) => {
    // Six times what is between the face and the middle of the shape, without losing small amounts.
    const [a, ...rest] = corners.map(({ point }) => minus(point, middleOf(shape.base.box)));
    return rest.slice(1).reduce((all, c, i) => all + dotOf(a!, crossOf(rest[i]!, c)) / 6, sum);
  }, 0);
}

/** Leaves out where level or upright sides of different shapes lie against each other. */
function withoutContacts(faces: readonly Face[]): Face[] {
  const flat = faces.map(({ corners }) => {
    const plane = planeOf(corners);
    const axis = plane.normal.findIndex((value) => Math.abs(value) > 1 - NEAR);
    if (axis < 0) return null;
    const isUp = plane.normal[axis]! > 0;
    const bounds = boundsOf(corners.map(({ point }) => ({ min: point, max: point })));
    return { axis: axis as Axis, isUp, place: corners[0]!.point[axis]!, bounds, plane };
  });
  return faces.flatMap((face, i) => {
    const own = flat[i];
    if (!own) return [face];
    const covers = faces.filter((_, j) => {
      const other = flat[j];
      if (!other || other.axis !== own.axis || other.isUp === own.isUp) return false;
      if (Math.abs(other.place - own.place) > 1e-3) return false;
      return [0, 1, 2].every(
        (k) =>
          k === own.axis ||
          Math.min(own.bounds.max[k]!, other.bounds.max[k]!) -
            Math.max(own.bounds.min[k]!, other.bounds.min[k]!) >
            NEAR,
      );
    });
    const parts = covers.reduce(
      (rest, { corners }) => {
        const { normal } = planeOf(corners);
        const edges = corners.map(({ point }, k): Plane => {
          const along = minus(corners[(k + 1) % corners.length]!.point, point);
          const out = crossOf(along, normal);
          const unit = scaled(out, 1 / (Math.hypot(...out) || 1));
          return { normal: unit, distance: dotOf(unit, point) };
        });
        return rest.flatMap((part) => carve(part, edges, { along: true, against: true }));
      },
      [face.corners],
    );
    return parts.map((corners) => ({ corners, slot: face.slot }));
  });
}

/** Without gaps where the corner of one face is on the edge of another. */
function trianglesFrom(faces: readonly Face[]): Triangle[] {
  const points = new Map<string, Vec3>();
  for (const { corners } of faces) {
    for (const { point } of corners) {
      points.set(point.map((value) => Math.round(value * 1e5)).join(), point);
    }
  }
  const sorted = [...points.values()].sort((a, b) => a[0] - b[0]);
  return faces.flatMap(({ corners, slot }) => {
    const all = corners
      .flatMap((a, i) => {
        const b = corners[(i + 1) % corners.length]!;
        return [a, ...pointsBetween(sorted, a.point, b.point).map((part) => mix(a, b, part))];
      })
      .filter(({ point }, i, list) => distance(point, list.at(i - 1)!.point) > NEAR);
    return fan(all).map((three): Triangle => {
      const [a, b, c] = three as [Corner, Corner, Corner];
      return {
        points: [a.point, b.point, c.point],
        slot,
        ...(a.normal && b.normal && c.normal ? { normals: [a.normal, b.normal, c.normal] } : {}),
        ...(a.uv && b.uv && c.uv ? { uvs: [a.uv, b.uv, c.uv] } : {}),
      };
    });
  });
}

/** Which of some points are on an edge between its ends, as parts of its length, in order. */
function pointsBetween(sorted: readonly Vec3[], a: Vec3, b: Vec3): number[] {
  const slack = 1e-5;
  const [from, to] = [Math.min(a[0], b[0]) - slack, Math.max(a[0], b[0]) + slack];
  let [low, high] = [0, sorted.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle]![0] < from) low = middle + 1;
    else high = middle;
  }
  const along = minus(b, a);
  const length = Math.hypot(...along);
  const parts: number[] = [];
  for (let i = low; i < sorted.length && sorted[i]![0] <= to; i++) {
    const offset = minus(sorted[i]!, a);
    const part = dotOf(offset, along) / length ** 2;
    if (part * length < slack || (1 - part) * length < slack) continue;
    if (Math.hypot(...minus(offset, scaled(along, part))) < slack) parts.push(part);
  }
  return parts.sort((x, y) => x - y);
}

/** The triangles of a convex face, none of which is only a line. */
function fan(corners: Corner[]): Corner[][] {
  if (corners.length < 3) return [];
  const from = (start: number): Corner[][] =>
    corners
      .slice(2)
      .map((_, i) => [0, i + 1, i + 2].map((k) => corners[(start + k) % corners.length]!));
  const isGood = (triangle: Corner[]): boolean => {
    const [a, b, c] = triangle.map(({ point }) => point) as [Vec3, Vec3, Vec3];
    const longest = Math.max(distance(a, b), distance(b, c), distance(c, a));
    return areaOf(triangle) > longest * NEAR;
  };
  for (let start = 0; start < corners.length; start++) {
    const triangles = from(start);
    if (triangles.every(isGood)) return triangles;
  }
  const middle = corners.reduce((sum, corner, i) => mix(sum, corner, 1 / (i + 1)));
  return corners.map((corner, i) => [middle, corner, corners[(i + 1) % corners.length]!]);
}

function mix(a: Corner, b: Corner, part: number): Corner {
  const point = a.point.map((v, i) => v + (b.point[i]! - v) * part) as Vec3;
  if (!a.normal || !b.normal || !a.uv || !b.uv) return { point };
  const normal = a.normal.map((v, i) => v + (b.normal![i]! - v) * part) as Vec3;
  return {
    point,
    normal: scaled(normal, 1 / (Math.hypot(...normal) || 1)),
    uv: [a.uv[0] + (b.uv[0] - a.uv[0]) * part, a.uv[1] + (b.uv[1] - a.uv[1]) * part],
  };
}

/** Like centerOf, without rounding, which is too much for a unit shape. */
function middleOf({ min, max }: Box): Vec3 {
  return [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
}

/** Like sizeOf, without rounding. */
function spanOf({ min, max }: Box): Vec3 {
  return minus(max, min);
}

function minus(a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function scaled(a: Readonly<Vec3>, times: number): Vec3 {
  return [a[0] * times, a[1] * times, a[2] * times];
}

function distance(a: Readonly<Vec3>, b: Readonly<Vec3>): number {
  return Math.hypot(...minus(a, b));
}
