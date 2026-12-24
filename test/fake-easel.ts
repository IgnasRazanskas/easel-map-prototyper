import { Quat, Vec3 as Vector } from 'playcanvas';
import type {
  CommandOptions,
  ComponentData,
  Easel,
  MeshData,
  NewObject,
  SceneObject,
  ToolOptions,
  Vec3,
} from '../editor/easel';

type Stored = { -readonly [K in keyof SceneObject]: SceneObject[K] };

/**
 * As much of Easel as the commands of this package need: a scene without a view.
 * @param stored The settings that the user had before.
 */
export function createFakeEasel(stored: object = {}) {
  const objects = new Map<string, Stored>();
  const commands = new Map<string, CommandOptions>();
  const tools = new Map<string, ToolOptions>();
  const written: { path: string; mesh: MeshData }[] = [];
  let selection: readonly string[] = [];

  const find = (id: string): Stored => {
    const object = objects.get(id);
    if (!object) throw new Error(`There is no object ${id}.`);
    return object;
  };
  const create = (list: readonly NewObject[], parent: string | null = null): string[] =>
    list.map((data) => {
      const id = `object-${objects.size + 1}-${Math.random()}`;
      objects.set(id, {
        id,
        name: data.name ?? 'Object',
        parent,
        children: [],
        enabled: data.enabled ?? true,
        tags: data.tags ?? [],
        position: data.position ?? [0, 0, 0],
        rotation: data.rotation ?? [0, 0, 0],
        scale: data.scale ?? [1, 1, 1],
        components: data.components ?? [],
      });
      if (parent !== null) find(parent).children = [...find(parent).children, id];
      create(data.children ?? [], id);
      return id;
    });
  const remove = (id: string): void => {
    const { parent, children } = find(id);
    children.forEach(remove);
    objects.delete(id);
    const above = parent === null ? undefined : objects.get(parent);
    if (above) above.children = above.children.filter((child) => child !== id);
  };
  const turn = (point: Readonly<Vec3>, rotation: Readonly<Vec3>, isBack = false): Vec3 => {
    const turned = new Quat().setFromEulerAngles(...rotation);
    const { x, y, z } = (isBack ? turned.invert() : turned).transformVector(new Vector(...point));
    return [x, y, z];
  };
  const toWorld = (id: string, point: Readonly<Vec3>): Vec3 => {
    const { position, rotation, scale, parent } = find(id);
    const scaled = point.map((value, i) => value * scale[i]!) as Vec3;
    const moved = turn(scaled, rotation).map((value, i) => value + position[i]!) as Vec3;
    return parent === null ? moved : toWorld(parent, moved);
  };
  const toLocal = (id: string, point: Readonly<Vec3>): Vec3 => {
    const { position, rotation, scale, parent } = find(id);
    const outer = parent === null ? point : toLocal(parent, point);
    const moved = outer.map((value, i) => value - position[i]!) as Vec3;
    return turn(moved, rotation, true).map((value, i) => value / scale[i]!) as Vec3;
  };

  const nothing = { remove: () => undefined };
  const easel = {
    scene: {
      objects: () => [...objects.values()].map((object) => ({ ...object })),
      get: (id: string) => (objects.has(id) ? { ...find(id) } : null),
      get selection() {
        return selection;
      },
      select: (ids: readonly string[]) => (selection = ids),
      create,
      delete: (ids: readonly string[]) => ids.forEach(remove),
      update: (changes: Parameters<Easel['scene']['update']>[0]) => {
        for (const { id, components = [], removeComponents = [], ...fields } of changes) {
          const object = Object.assign(find(id), fields);
          const all = new Map(object.components.map((c): [string, ComponentData] => [c.type, c]));
          for (const type of removeComponents) all.delete(type);
          for (const c of components) all.set(c.type, { ...all.get(c.type), ...c });
          object.components = [...all.values()];
        }
      },
      step: (_label: string, change: () => unknown) => change(),
      toWorld,
      toLocal,
      on: () => nothing,
    },
    sceneView: {
      addTool: (tool: ToolOptions) => {
        tools.set(tool.id, tool);
        return nothing;
      },
      addSection: () => nothing,
      entityOf: () => null,
    },
    inspector: { addSection: () => nothing },
    commands: {
      add: (command: CommandOptions) => {
        commands.set(command.id, command);
        return nothing;
      },
    },
    assets: {
      list: () => written.map(({ path }) => ({ path, size: 1 })),
      writeMesh: async (path: string, mesh: MeshData) => void written.push({ path, mesh }),
    },
    storage: { get: () => stored, set: () => undefined },
    ui: {},
    notify: () => undefined,
  } as unknown as Easel;
  return { easel, commands, tools, written };
}
