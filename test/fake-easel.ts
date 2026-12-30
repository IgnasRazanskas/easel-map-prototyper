import { Quat, Vec3 as Vector } from 'playcanvas';
import type {
  CommandOptions,
  ComponentData,
  ControlOptions,
  Easel,
  InspectorSectionOptions,
  MeshData,
  NewObject,
  SceneObject,
  ToolOptions,
  Vec3,
} from '../editor/easel';

/** Being static is what was said of the object itself. */
type Stored = { -readonly [K in keyof SceneObject]: SceneObject[K] } & { static?: boolean };

/** As much of an element as this package needs, because tests have no page. */
export class FakeElement {
  readonly style: Record<string, string> = {};
  children: FakeElement[] = [];
  textContent = '';
  disabled = false;
  private readonly listeners = new Map<string, ((event: object) => void)[]>();

  append(...elements: FakeElement[]): void {
    this.children.push(...elements);
  }
  replaceChildren(...elements: FakeElement[]): void {
    this.children = elements;
  }
  remove(): void {}
  querySelector(): null {
    return null;
  }
  addEventListener(event: string, listener: (event: object) => void): void {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
  }
  /** Calls the listeners of this element and all in it. */
  fire(event: string): void {
    this.listeners.get(event)?.forEach((listener) => listener({ target: this }));
    this.children.forEach((child) => child.fire(event));
  }
}

/**
 * As much of Easel as the commands of this package need: a scene without a view.
 * @param stored The settings that the user had before.
 * @param knowsStatic False for an Easel from before objects could be static.
 */
export function createFakeEasel(stored: object = {}, knowsStatic = true) {
  let objects = new Map<string, Stored>();
  const commands = new Map<string, CommandOptions>();
  const tools = new Map<string, ToolOptions>();
  const written: { path: string; mesh: MeshData }[] = [];
  /** Files that are not meshes, by their paths. */
  const files = new Map<string, string>();
  const sections = new Map<string, InspectorSectionOptions>();
  /** The controls that were made last, by their labels. */
  const controls = new Map<string, { value: unknown; onChange?(value: never): void }>();
  let selection: readonly string[] = [];

  /** The steps that can be undone, and what was there before them. */
  const steps: { label: string; before: Map<string, Stored> }[] = [];
  let depth = 0;
  const beginStep = (label: string) => {
    const before = structuredClone(objects);
    if (depth++ === 0) steps.push({ label, before });
    const end = (): void => void depth--;
    return { end, cancel: () => (end(), (objects = before), changed()) };
  };
  const listeners = new Set<() => void>();
  let isWaiting = false;
  const changed = (): void => {
    if (isWaiting) return;
    isWaiting = true;
    queueMicrotask(() => {
      isWaiting = false;
      listeners.forEach((listener) => listener());
    });
  };
  const inStep = <T>(label: string, change: () => T): T => {
    const step = beginStep(label);
    const result = change();
    step.end();
    changed();
    return result;
  };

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
        ...('static' in data ? { static: data.static as boolean } : {}),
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

  const isStatic = ({ static: own, parent }: Stored): boolean =>
    own ?? (parent !== null && isStatic(find(parent)));
  const describe = (object: Stored): SceneObject => {
    const { static: _own, ...rest } = object;
    return knowsStatic ? Object.assign(rest, { static: isStatic(object) }) : rest;
  };

  const nothing = { remove: () => undefined };
  const control = (label: string, options: ControlOptions<unknown>) => {
    const field = { ...options, element: new FakeElement() };
    controls.set(label, field);
    return field;
  };
  const easel = {
    scene: {
      objects: () => [...objects.values()].map(describe),
      get: (id: string) => (objects.has(id) ? describe(find(id)) : null),
      get selection() {
        return selection;
      },
      select: (ids: readonly string[]) => (selection = ids),
      create: (list: readonly NewObject[], parent: string | null = null) =>
        inStep('Create', () => create(list, parent)),
      delete: (ids: readonly string[]) => inStep('Delete', () => ids.forEach(remove)),
      update: (changes: Parameters<Easel['scene']['update']>[0]) =>
        inStep('Edit', () => {
          for (const { id, components = [], removeComponents = [], ...fields } of changes) {
            if ('static' in fields && !knowsStatic) throw new Error('static is not a field.');
            const object = Object.assign(find(id), fields);
            const all = new Map(object.components.map((c): [string, ComponentData] => [c.type, c]));
            for (const type of removeComponents) all.delete(type);
            for (const c of components) all.set(c.type, { ...all.get(c.type), ...c });
            object.components = [...all.values()];
          }
        }),
      step: inStep,
      beginStep,
      toWorld,
      toLocal,
      on: (event: string, listener: () => void) => {
        if (event === 'changed') listeners.add(listener);
        return { remove: () => listeners.delete(listener) };
      },
    },
    sceneView: {
      addTool: (tool: ToolOptions) => {
        tools.set(tool.id, tool);
        return nothing;
      },
      addSection: () => nothing,
      addDrawing: () => nothing,
      entityOf: () => null,
      /** From the front, with 100 pixels for a metre. */
      toScreen: ([x, y]: Vec3) => ({ x: x * 100, y: -y * 100 }),
      element: new FakeElement(),
    },
    inspector: {
      addSection: (section: InspectorSectionOptions) => {
        sections.set(section.id, section);
        return nothing;
      },
    },
    commands: {
      add: (command: CommandOptions) => {
        commands.set(command.id, command);
        return nothing;
      },
    },
    assets: {
      list: () =>
        [...written.map(({ path }) => path), ...files.keys()].map((path) => ({ path, size: 1 })),
      write: async (path: string, text: string) => void files.set(path, text),
      readText: async (path: string) => files.get(path)!,
      writeMesh: async (path: string, mesh: MeshData) => void written.push({ path, mesh }),
    },
    storage: { get: () => stored, set: () => undefined },
    ui: {
      number: control,
      checkbox: control,
      note: (text: string) => Object.assign(new FakeElement(), { textContent: text }),
      button: (label: string) => Object.assign(new FakeElement(), { textContent: label }),
      buttons: () => new FakeElement(),
      row: (_label: string, element: FakeElement) => element,
    },
    notify: () => undefined,
    onStop: () => undefined,
  } as unknown as Easel;
  const undo = (): void => {
    objects = steps.pop()!.before;
    changed();
  };

  /** Shows the section of the Inspector for what is selected. */
  function inspect() {
    const chosen = selection.map((id) => easel.scene.get(id)!);
    const section = sections.get('block')!;
    if (!section.when!(chosen)) return null;
    controls.clear();
    const element = new FakeElement();
    const close = section.mount(element as unknown as HTMLElement, chosen) as () => void;
    const textOf = (inside: FakeElement): string[] =>
      [inside.textContent, ...inside.children.flatMap(textOf)].filter(Boolean);
    return {
      close,
      labels: () => [...controls.keys()],
      value: (label: string) => controls.get(label)!.value,
      text: () => textOf(element).join('|'),
      /** Types or drags to a value, without letting go. */
      drag: (label: string, value: unknown) => {
        const field = controls.get(label)!;
        field.value = value;
        field.onChange!(value as never);
      },
      /** Lets go, and waits until files are written. */
      release: async () => {
        element.fire('change');
        await new Promise((resolve) => setTimeout(resolve));
      },
    };
  }
  return { easel, commands, tools, written, files, steps, undo, inspect };
}
