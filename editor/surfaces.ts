import type { Entity, Mesh } from 'playcanvas';
import type { Axis, Box } from './boxes';
import type { MeshData, Vec3 } from './easel';

type Three<T> = [T, T, T];

/** Its corners go counterclockwise, seen from its front. */
export interface Triangle {
  points: Three<Vec3>;
  /** The slot of its material. */
  slot: number;
  /** One for each corner, on round sides, which look smooth. */
  normals?: Three<Vec3>;
  /** Where an image is on it. By default it repeats once a metre. */
  uvs?: Three<[number, number]>;
}

export interface SlotBox {
  box: Box;
  slot: number;
}

/** Closer than this is the same place. */
const NEAR = 1e-3;

// --- Reading ----------------------------------------------------------------------------------------

interface MeshShape {
  positions: number[];
  indices: number[];
  normals: number[];
  uvs: number[];
}

const shapes = new WeakMap<Mesh, MeshShape>();

/** The triangles that an entity draws, in the world. */
export function trianglesOf(entity: Entity): Triangle[] {
  return (entity.render?.meshInstances ?? []).flatMap(({ mesh, node }, slot) => {
    if (!mesh) return [];
    let shape = shapes.get(mesh);
    if (!shape) {
      shape = { positions: [], indices: [], normals: [], uvs: [] };
      mesh.getPositions(shape.positions);
      mesh.getIndices(shape.indices);
      mesh.getNormals(shape.normals);
      mesh.getUvs(0, shape.uvs);
      shapes.set(mesh, shape);
    }
    const { positions, indices, normals, uvs } = shape;
    const m = node.getWorldTransform().data;
    const point = (index: number): Vec3 => {
      const [x, y, z] = [0, 1, 2].map((i) => positions[index * 3 + i]!) as Vec3;
      return [0, 1, 2].map((i) => m[i]! * x + m[i + 4]! * y + m[i + 8]! * z + m[i + 12]!) as Vec3;
    };
    const columns = [0, 4, 8].map((i): Vec3 => [m[i]!, m[i + 1]!, m[i + 2]!]) as Three<Vec3>;
    const vectorOf = (list: number[], index: number): Vec3 =>
      [0, 1, 2].map((i) => list[index * 3 + i]!) as Vec3;
    const triangles: Triangle[] = [];
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const corners: Three<number> = [indices[i]!, indices[i + 1]!, indices[i + 2]!];
      const triangle: Triangle = { points: corners.map(point) as Three<Vec3>, slot };
      triangles.push(triangle);
      if (normals.length === 0 || uvs.length === 0) continue;
      const face = normalOf(corners.map((index) => vectorOf(positions, index)) as Three<Vec3>);
      const own = corners.map((index) => vectorOf(normals, index));
      // Flat ones do without, and get an image that fits to what is around them.
      if (own.every((normal) => dotOf(normal, face) > 0.9999)) continue;
      triangle.normals = own.map((normal) => turnNormal(normal, columns)) as Three<Vec3>;
      triangle.uvs = corners.map((index) => [uvs[index * 2]!, uvs[index * 2 + 1]!]) as Three<
        [number, number]
      >;
    }
    return triangles;
  });
}

/** Whether something can stand on a triangle without sliding: it is level, and faces up. */
export function isLevel({ points: [a, b, c] }: Triangle): boolean {
  if (Math.abs(a[1] - b[1]) > NEAR || Math.abs(a[1] - c[1]) > NEAR) return false;
  return normalOf([a, b, c])[1] > 0;
}

/**
 * How far a level surface goes from a point on it in a direction, also over several objects that
 * touch each other. @returns The place of its edge on the axis.
 */
export function levelEdge(
  triangles: readonly Triangle[],
  point: Readonly<Vec3>,
  axis: 0 | 2,
  sign: 1 | -1,
): number {
  const other = axis === 0 ? 2 : 0;
  const spans = triangles
    .filter(({ points }) => Math.abs(points[0][1] - point[1]) < NEAR)
    .flatMap(({ points }) => {
      // Where the line through the point crosses the sides of the triangle.
      const crossings = points.flatMap((a, i) => {
        const b = points[(i + 1) % 3]!;
        const [before, after] = [a[other] - point[other], b[other] - point[other]];
        if (before * after > 0) return [];
        if (before === after) return [a[axis], b[axis]];
        return [a[axis] + ((b[axis] - a[axis]) * before) / (before - after)];
      });
      return crossings.length > 0
        ? [[Math.min(...crossings), Math.max(...crossings)] as const]
        : [];
    });
  let edge = point[axis];
  for (;;) {
    const here = edge;
    for (const [from, to] of spans) {
      if (from > here + NEAR || to < here - NEAR) continue;
      edge = sign === 1 ? Math.max(edge, to) : Math.min(edge, from);
    }
    if (Math.abs(edge - here) < 1e-6) return edge;
  }
}

// --- Making -----------------------------------------------------------------------------------------

/**
 * The outside of boxes that touch or overlap, in as few rectangles as is simple: without the sides
 * that are inside, and with one rectangle for sides next to each other in the same slot.
 */
export function outsideOf(boxes: readonly SlotBox[]): Triangle[] {
  const tidy = alignCorners(boxes);
  return ([0, 1, 2] as const).flatMap((axis) =>
    [1, -1].flatMap((sign) => {
      const faceOf = ({ box }: SlotBox): number => (sign === 1 ? box.max[axis] : box.min[axis]);
      const places = [...new Set(tidy.map(faceOf))];
      return places.flatMap((place) => {
        const faces = tidy.filter((box) => faceOf(box) === place);
        const covers = tidy.filter(({ box }) =>
          sign === 1
            ? box.min[axis] <= place && box.max[axis] > place
            : box.max[axis] >= place && box.min[axis] < place,
        );
        return rectanglesOf(faces, covers, axis).flatMap(({ from, to, slot }) => {
          const point = (u: number, v: number): Vec3 => {
            const at: Vec3 = [place, place, place];
            at[(axis + 1) % 3] = u;
            at[(axis + 2) % 3] = v;
            return at;
          };
          const [a, b] = [point(from[0], from[1]), point(to[0], from[1])];
          const [c, d] = [point(to[0], to[1]), point(from[0], to[1])];
          const corners = sign === 1 ? [a, b, c, d] : [a, d, c, b];
          return [
            { points: [corners[0]!, corners[1]!, corners[2]!], slot },
            { points: [corners[0]!, corners[2]!, corners[3]!], slot },
          ] satisfies Triangle[];
        });
      });
    }),
  );
}

interface Rectangle {
  from: [number, number];
  to: [number, number];
  slot: number;
}

/** What is seen of sides in one plane, where others stand in front of them. */
function rectanglesOf(
  faces: readonly SlotBox[],
  covers: readonly SlotBox[],
  axis: Axis,
): Rectangle[] {
  const axes = [((axis + 1) % 3) as Axis, ((axis + 2) % 3) as Axis] as const;
  const [us, vs] = axes.map((a) => {
    const values = [...faces, ...covers].flatMap(({ box }) => [box.min[a], box.max[a]]);
    return [...new Set(values)].sort((x, y) => x - y);
  }) as [number[], number[]];
  const [columnOf, rowOf] = [us, vs].map((list) => new Map(list.map((value, i) => [value, i])));
  // A cell between two lines next to each other has a slot + 1, or 0 for nothing.
  const cells = new Uint16Array(us.length * vs.length);
  const paint = ({ min, max }: Box, value: (before: number) => number): void => {
    const [firstU, lastU] = [columnOf!.get(min[axes[0]])!, columnOf!.get(max[axes[0]])!];
    const [firstV, lastV] = [rowOf!.get(min[axes[1]])!, rowOf!.get(max[axes[1]])!];
    for (let v = firstV; v < lastV; v++) {
      for (let u = firstU; u < lastU; u++) {
        const cell = v * us.length + u;
        cells[cell] = value(cells[cell]!);
      }
    }
  };
  for (const { box, slot } of faces) paint(box, (before) => before || slot + 1);
  for (const { box } of covers) paint(box, () => 0);

  const rectangles: Rectangle[] = [];
  const cellAt = (u: number, v: number): number => cells[v * us.length + u]!;
  for (let v = 0; v < vs.length - 1; v++) {
    for (let u = 0; u < us.length - 1; u++) {
      const value = cellAt(u, v);
      if (value === 0) continue;
      let [endU, endV] = [u + 1, v + 1];
      while (endU < us.length - 1 && cellAt(endU, v) === value) endU++;
      const isSame = (row: number): boolean => {
        for (let i = u; i < endU; i++) if (cellAt(i, row) !== value) return false;
        return true;
      };
      while (endV < vs.length - 1 && isSame(endV)) endV++;
      for (let row = v; row < endV; row++) {
        cells.fill(0, row * us.length + u, row * us.length + endU);
      }
      rectangles.push({ from: [us[u]!, vs[v]!], to: [us[endU]!, vs[endV]!], slot: value - 1 });
    }
  }
  return rectangles;
}

/** Puts corners in the same place that only differ by rounding, or there would be thin gaps. */
function alignCorners(boxes: readonly SlotBox[]): SlotBox[] {
  const places = ([0, 1, 2] as const).map((axis) => {
    const values = boxes.flatMap(({ box }) => [box.min[axis], box.max[axis]]).sort((a, b) => a - b);
    const aligned = new Map<number, number>();
    let last = -Infinity;
    for (const value of values) {
      if (value - last > NEAR) last = value;
      aligned.set(value, last);
    }
    return aligned;
  });
  const align = (point: Vec3): Vec3 =>
    point.map((value, axis) => places[axis]!.get(value)!) as Vec3;
  return boxes.map(({ box, slot }) => ({
    box: { min: align(box.min), max: align(box.max) },
    slot,
  }));
}

/**
 * A mesh of triangles, with images that repeat once a metre on every flat side.
 * @param shift Moves the images on flat sides, for meshes with their middle at the origin.
 * @returns It with the slots that are used, as the mesh counts them without the others.
 */
export function meshOf(
  triangles: readonly Triangle[],
  shift = 0,
): { mesh: MeshData; slots: number[] } {
  const slots = [...new Set(triangles.map(({ slot }) => slot))].sort((a, b) => a - b);
  const corners = triangles.flatMap(({ points, normals, uvs }) => {
    const face = normalOf(points);
    const [right, up] = imageAxes(face);
    return points.map((point, i) => ({
      point,
      normal: normals?.[i] ?? face,
      // Images start at the top, so their second number goes down.
      uv: uvs?.[i] ?? [dotOf(point, right) + shift, shift - dotOf(point, up)],
    }));
  });
  return {
    mesh: {
      positions: corners.flatMap(({ point }) => point),
      indices: corners.map((_, i) => i),
      normals: corners.flatMap(({ normal }) => normal),
      uvs: corners.flatMap(({ uv }) => uv),
      slots: triangles.map(({ slot }) => slots.indexOf(slot)),
    },
    slots,
  };
}

/** The directions on a side in which an image goes right and up. */
function imageAxes(normal: Vec3): [Vec3, Vec3] {
  const [x, y, z] = normal;
  const length = Math.hypot(x, z);
  if (length < NEAR)
    return [
      [1, 0, 0],
      [0, 0, y > 0 ? -1 : 1],
    ];
  const right: Vec3 = [z / length, 0, -x / length];
  return [right, crossOf(normal, right)];
}

/** A slope of 1 × 1 × 1 around the origin, which rises towards +Z. */
export function unitSlope(): Triangle[] {
  const [low, high] = [-0.5, 0.5];
  const a = [low, high].map((x): Vec3 => [x, low, low]) as [Vec3, Vec3];
  const b = [low, high].map((x): Vec3 => [x, low, high]) as [Vec3, Vec3];
  const c = [low, high].map((x): Vec3 => [x, high, high]) as [Vec3, Vec3];
  const all: Triangle['points'][] = [
    [a[0], c[0], c[1]],
    [a[0], c[1], a[1]],
    [a[0], a[1], b[1]],
    [a[0], b[1], b[0]],
    [b[0], b[1], c[1]],
    [b[0], c[1], c[0]],
    [a[0], b[0], c[0]],
    [a[1], c[1], b[1]],
  ];
  return all.map((points) => ({ points, slot: 0 }));
}

/**
 * Turns a normal like the triangle that it is on.
 * @param columns Where the three axes go, with their length.
 */
export function turnNormal(normal: Vec3, [x, y, z]: Readonly<Three<Vec3>>): Vec3 {
  const [a, b, c] = [crossOf(y, z), crossOf(z, x), crossOf(x, y)];
  const turned = [0, 1, 2].map((i) => a[i]! * normal[0] + b[i]! * normal[1] + c[i]! * normal[2]);
  const length = Math.hypot(...turned) || 1;
  return turned.map((value) => value / length) as Vec3;
}

function normalOf([a, b, c]: Triangle['points']): Vec3 {
  const normal = crossOf(
    [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
    [c[0] - a[0], c[1] - a[1], c[2] - a[2]],
  );
  const length = Math.hypot(...normal) || 1;
  return [normal[0] / length, normal[1] / length, normal[2] / length];
}

export function crossOf([ax, ay, az]: Vec3, [bx, by, bz]: Vec3): Vec3 {
  return [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
}

export function dotOf(a: Readonly<Vec3>, b: Readonly<Vec3>): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
