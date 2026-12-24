// Written by Easel, for code editors. “Update Types” in the Package Manager writes it again.

/**
 * What a package can do in the Easel editor. A package extends the editor with a module in its
 * `editor/` folder that exports `activate`:
 *
 * ```js
 * // editor/index.js
 * // @ts-check
 * /** @param {import('./easel').Easel} easel *\/
 * export function activate(easel) {
 *   easel.commands.add({ id: 'hello', title: 'Say Hello', run: () => easel.notify('Hello!') });
 * }
 * ```
 *
 * Everything a package adds goes away by itself when the package is removed, turned off or changed.
 * The guide with examples is docs/editor-packages.md of Easel.
 */

import type { AppBase, CameraComponent, Entity } from 'playcanvas';

/** Called when the package starts. What it returns is called when it stops. */
export type Activate = (easel: Easel) => void | Cleanup | Promise<void | Cleanup>;

export type Cleanup = () => void;

export type Vec3 = [x: number, y: number, z: number];

/** `'#ff8000'`, or red, green and blue from 0 to 1. */
export type Color = string | readonly number[];

/** Something a package added. It can take it away again itself. */
export interface Added {
  remove(): void;
}

export interface Easel {
  /** Goes up when something is added to this API. */
  readonly apiVersion: 1;
  readonly package: PackageAbout;
  readonly views: Views;
  readonly sceneView: SceneView;
  readonly scene: SceneAccess;
  readonly inspector: InspectorAccess;
  readonly commands: Commands;
  readonly assets: Assets;
  readonly ui: Ui;
  readonly storage: Storage;
  /** Shows a message in the corner of the window for a few seconds. */
  notify(message: string): void;
  /** Asks a question in a dialog. Resolves to true if the user agrees. */
  confirm(question: string, options?: { detail?: string; accept?: string }): Promise<boolean>;
  /** Calls back when the package stops, for what it did outside of this API. */
  onStop(cleanup: Cleanup): void;
}

export interface PackageAbout {
  /** The name that code imports the package by, such as `map-prototyper`. */
  readonly name: string;
  readonly title: string;
  /** From `package.json`. Empty without one. */
  readonly version: string;
  /** The address of a file in the package, for images, `fetch` and so on. */
  url(path: string): string;
}

// --- Panels ---------------------------------------------------------------------------------------

/** The panels of Easel itself. */
export type PanelName =
  | 'hierarchy'
  | 'scene'
  | 'inspector'
  | 'project'
  | 'animGraph'
  | 'versionControl'
  | 'claude'
  | 'serverConsole'
  | 'console';

export interface Views {
  /**
   * Adds a panel of its own. Users can move, resize and close it like every other panel, and get it
   * back with **Add Tab** in the menu of the tabs.
   */
  add(view: ViewOptions): View;
  /** Adds a strip to a panel of Easel, above or below what is in it. */
  extend(panel: PanelName, strip: StripOptions): Added;
  /**
   * The element of a panel of Easel, to change what is in it. What is inside can be different in
   * every version of Easel, so use the rest of this API where it can do the same.
   */
  element(panel: PanelName): HTMLElement;
  /** Makes sure that a panel of Easel can be seen. */
  show(panel: PanelName): void;
  /** Adds a style sheet to the window. An imported `.css` file does the same. */
  addStyle(css: string): Added;
}

export interface ViewOptions {
  /** Letters, digits, `-` and `_`. Easel remembers where the panel is by it. */
  id: string;
  title: string;
  /** Fills the empty panel. What it returns is called when the panel is taken away. */
  mount(element: HTMLElement): void | Cleanup;
  /** Whether it opens by itself the first time. Later it is as the user left it. True by default. */
  open?: boolean;
  /** The panel that it opens next to, as a tab. `'inspector'` by default. */
  beside?: PanelName;
}

export interface View extends Added {
  /** Opens the panel, or brings it to the front. */
  show(): void;
  readonly isShown: boolean;
}

export interface StripOptions {
  place?: 'top' | 'bottom';
  mount(element: HTMLElement): void | Cleanup;
}

// --- Scene view -----------------------------------------------------------------------------------

export interface SceneView {
  /**
   * Adds a section to the sidebar of the Scene view, which has a tab for each package along the
   * right edge. A click on the tab, or `N`, shows its sections, and a click on a title folds one.
   */
  addSection(section: SectionOptions): Section;
  /** Adds a button to the tools at the left of the Scene view, which starts and stops the tool. */
  addTool(tool: ToolOptions): Tool;
  /** Draws in the Scene view, whatever tool is active. Called for every frame. */
  addDrawing(draw: (draw: Draw) => void): Added;
  /** What is at a point of the Scene view, in pixels from its top left corner. */
  hit(x: number, y: number, options?: HitOptions): Hit | null;
  /** Where a point of the world is in the Scene view. Null if it is behind the camera. */
  toScreen(point: Readonly<Vec3>): { x: number; y: number } | null;
  /** Moves the camera so that these objects fill the view. */
  frame(ids: readonly string[]): void;
  /** Lies over the Scene view, for elements of your own. Only elements in it take the pointer. */
  readonly element: HTMLElement;
  /** For entities of your own: help lines, previews. They are never saved, selected or in a game. */
  readonly overlay: Entity;
  /** The entity that shows an object. Easel can replace it at any time, so do not keep it. */
  entityOf(id: string): Entity | null;
  /** The PlayCanvas application that draws the Scene view. */
  readonly app: AppBase;
  readonly camera: CameraComponent;
}

export interface SectionOptions {
  id: string;
  title: string;
  /**
   * The title of its tab, best one or two words. Sections with the same tab are together, also those
   * of other packages. The title of the package by default.
   */
  tab?: string;
  mount(element: HTMLElement): void | Cleanup;
  /** Whether it is unfolded the first time. True by default. */
  open?: boolean;
}

export interface Section extends Added {
  /** Opens the tab of this section and unfolds it. */
  show(): void;
}

export interface ToolOptions {
  id: string;
  title: string;
  icon?: Icon;
  /** How to use it, shown at the bottom of the Scene view while the tool is active. */
  hint?: string;
  /** Such as `'B'` or `'Shift+B'`. Starts and stops the tool. */
  shortcut?: string;
  /** The CSS cursor while the tool is active. `'crosshair'` by default. */
  cursor?: string;
  activate?(): void;
  /** The user chose another tool or pressed Escape, or the package stops. */
  deactivate?(): void;
  /** The left button was pressed. Moves and the release follow, also outside of the view. */
  pointerDown?(pointer: ToolPointer): void;
  /** The mouse moved over the view. `pointer.isDown` tells whether the left button is held. */
  pointerMove?(pointer: ToolPointer): void;
  pointerUp?(pointer: ToolPointer): void;
  /** What was started with `pointerDown` has to be undone: Escape was pressed while dragging. */
  cancel?(): void;
  /** A key was pressed while the tool is active. Return true to keep it from Easel. */
  keyDown?(event: KeyboardEvent): boolean | void;
  /**
   * The mouse wheel was turned over the view, or anywhere while the left button is held. Return true
   * to keep it from Easel, which changes the speed of flying with it.
   * @param steps 1 for each notch up and -1 for each down. Touchpads give parts of a step.
   */
  wheel?(steps: number, pointer: ToolPointer): boolean | void;
  /** Draws in the Scene view while the tool is active. Called for every frame. */
  draw?(draw: Draw): void;
}

export interface Tool extends Added {
  readonly isActive: boolean;
  activate(): void;
  deactivate(): void;
}

/** The mouse over the Scene view. */
export interface ToolPointer {
  /** In pixels from the top left corner of the view. */
  readonly x: number;
  readonly y: number;
  /** Whether the left button is held. */
  readonly isDown: boolean;
  readonly shift: boolean;
  /** Ctrl, or Cmd on macOS. */
  readonly ctrl: boolean;
  /** From the camera through the mouse. The direction has a length of 1. */
  readonly ray: { readonly origin: Vec3; readonly direction: Vec3 };
  /** The nearest face of an object under the mouse. */
  hit(options?: HitOptions): Hit | null;
  /** Where the mouse is on a plane through `point`. Null if it does not point there. */
  onPlane(point: Readonly<Vec3>, normal: Readonly<Vec3>): Vec3 | null;
  /** Where the mouse is on the ground: the plane at a height, 0 by default. */
  onGround(height?: number): Vec3 | null;
}

export interface HitOptions {
  /** Only looks at the objects for which this returns true. */
  filter?(id: string): boolean;
}

export interface Hit {
  /** The id of the object. */
  readonly id: string;
  readonly point: Vec3;
  /** Points away from the face, with a length of 1. */
  readonly normal: Vec3;
  /** From the camera. */
  readonly distance: number;
}

/** Draws for one frame, in world space and over the scene. */
export interface Draw {
  line(from: Readonly<Vec3>, to: Readonly<Vec3>, color?: Color): void;
  /** Lines from each point to the next, and from the last one to the first if `closed`. */
  path(points: readonly Readonly<Vec3>[], color?: Color, closed?: boolean): void;
  /** The edges of a box between two corners. */
  box(min: Readonly<Vec3>, max: Readonly<Vec3>, color?: Color): void;
  /** Text next to a point of the world. */
  label(point: Readonly<Vec3>, text: string): void;
}

// --- The scene ------------------------------------------------------------------------------------

/** A component as it is in a scene file, such as `{ type: 'mesh-renderer', mesh: 'builtin:cube' }`. */
export type ComponentData = { type: string } & Record<string, unknown>;

/** A copy of an object. Changing it changes nothing in the scene; `update` does. */
export interface SceneObject {
  readonly id: string;
  readonly name: string;
  readonly parent: string | null;
  /** The ids of the objects in it. */
  readonly children: readonly string[];
  readonly enabled: boolean;
  readonly tags: readonly string[];
  /** Relative to the parent, like `rotation` and `scale`. */
  readonly position: Vec3;
  /** Euler angles in degrees. */
  readonly rotation: Vec3;
  readonly scale: Vec3;
  /** All but the Transform. */
  readonly components: readonly ComponentData[];
}

/** What an object can have. Everything that is left out gets its default, or stays as it is. */
export interface ObjectFields {
  name?: string;
  enabled?: boolean;
  tags?: string[];
  position?: Vec3;
  rotation?: Vec3;
  scale?: Vec3;
  components?: ComponentData[];
}

export interface NewObject extends ObjectFields {
  /** Lets components of the objects that are created with it name this one, instead of its id. */
  key?: string;
  /** The path of a prefab below `public/`, to add an instance of it. */
  prefab?: string;
  children?: NewObject[];
}

export interface ObjectChange extends ObjectFields {
  id: string;
  /** The types of components to take off. */
  removeComponents?: string[];
}

/**
 * The open scene, or the prefab that is open in prefab mode. Changes can be undone: each call is one
 * step, and all calls inside `step` are one together.
 */
export interface SceneAccess {
  /** All objects, parents before their children. */
  objects(): SceneObject[];
  get(id: string): SceneObject | null;
  /** The ids of the selected objects. The last one was selected last. */
  readonly selection: readonly string[];
  select(ids: readonly string[]): void;
  /** Adds objects. Throws an error that says what is wrong with them. @returns The new ids. */
  create(objects: readonly NewObject[], parent?: string | null): string[];
  /** Changes objects. Only the fields that are given change. */
  update(changes: readonly ObjectChange[]): void;
  /** Deletes objects with everything in them. */
  delete(ids: readonly string[]): void;
  /**
   * Runs changes as one undo step. If it throws, all of them are taken back. It cannot wait for
   * something; `beginStep` is for that.
   */
  step<T>(label: string, change: () => T): T;
  /**
   * Starts an undo step that takes a while, such as a drag. Changes until `end` are part of it, and
   * `cancel` takes them back.
   */
  beginStep(label: string): { end(): void; cancel(): void };
  /** A point in the space of an object, in the world. */
  toWorld(id: string, point: Readonly<Vec3>): Vec3;
  /** A point of the world, in the space of an object. */
  toLocal(id: string, point: Readonly<Vec3>): Vec3;
  /**
   * Calls back after something happened:
   * - `changed`: objects were changed, added or deleted, also by undo
   * - `selected`: other objects were selected
   * - `opened`: another scene or prefab is shown, so ids from before are gone
   */
  on(event: 'changed' | 'selected' | 'opened', listener: () => void): Added;
}

export interface InspectorAccess {
  /** Adds a section below the components of the selected objects. */
  addSection(section: InspectorSectionOptions): Added;
}

export interface InspectorSectionOptions {
  id: string;
  title: string;
  /** Whether to show it for these objects. Always by default. */
  when?(objects: readonly SceneObject[]): boolean;
  /** Fills the section. It is called again each time the Inspector shows something else. */
  mount(element: HTMLElement, objects: readonly SceneObject[]): void | Cleanup;
}

// --- Commands -------------------------------------------------------------------------------------

export interface Commands {
  /** Adds a command to the Packages menu of the window. */
  add(command: CommandOptions): Added;
}

export interface CommandOptions {
  id: string;
  title: string;
  /** Such as `'Ctrl+Alt+B'`. Ctrl is Cmd on macOS. Shortcuts of Easel itself go first. */
  shortcut?: string;
  /** Also adds it to the menu of a right-click on objects, in the Scene view and the Hierarchy. */
  forObjects?: boolean;
  /** Whether it can be used now. Always by default. */
  enabled?(): boolean;
  run(): void | Promise<void>;
}

// --- Files ----------------------------------------------------------------------------------------

/** The files in `public/` of the project. Paths are relative to it, such as `maps/wall.mesh.glb`. */
export interface Assets {
  /** Every file, also those of linked packages. */
  list(): { readonly path: string; readonly size: number }[];
  read(path: string): Promise<Uint8Array>;
  readText(path: string): Promise<string>;
  /** Writes a file, and its folders. Undo does not take it back. */
  write(path: string, contents: string | Uint8Array): Promise<void>;
  /** Writes a mesh that a Mesh Renderer can use. The path ends with `.mesh.glb`. */
  writeMesh(path: string, mesh: MeshData): Promise<void>;
}

/** Triangles. Their front is the side from which the corners go counterclockwise. */
export interface MeshData {
  /** Three numbers for each vertex. */
  positions: ArrayLike<number>;
  /** Three for each triangle. */
  indices: ArrayLike<number>;
  /** Three numbers for each vertex. Without them, every face is flat. */
  normals?: ArrayLike<number>;
  /** Two numbers for each vertex. */
  uvs?: ArrayLike<number>;
  /**
   * The slot for a material of each triangle, counted from 0 without leaving one out. All are in one
   * slot by default.
   */
  slots?: ArrayLike<number>;
}

// --- Controls -------------------------------------------------------------------------------------

/** The name of an icon of Easel, or the markup of one: 16 by 16, and with `currentColor`. */
export type Icon = IconName | `<svg${string}`;

export type IconName =
  | 'gameObject'
  | 'prefab'
  | 'file'
  | 'scene'
  | 'material'
  | 'mesh'
  | 'image'
  | 'ui'
  | 'move'
  | 'rotate'
  | 'scale'
  | 'folder'
  | 'camera'
  | 'light'
  | 'particles'
  | 'sound'
  | 'repeat'
  | 'stop'
  | 'pause'
  | 'lock'
  | 'back'
  | 'more';

/** An input with its label. */
export interface Control<T> {
  readonly element: HTMLElement;
  /** Setting it does not call `onChange`. */
  value: T;
  disabled: boolean;
}

export interface ControlOptions<T> {
  value: T;
  /** Shown while the mouse is over the label. */
  tip?: string;
  /** Called while the user types or drags. */
  onChange?(value: T): void;
}

export interface MenuItem {
  label?: string;
  /** A line instead of an entry. */
  separator?: boolean;
  disabled?: boolean;
  run?(): void;
  /** Entries of a menu inside the menu. */
  items?: MenuItem[];
}

/** Makes controls that look and work like those of Easel. Append their `element` to a view. */
export interface Ui {
  button(
    label: string,
    onClick: () => void | Promise<void>,
    options?: { icon?: Icon; tip?: string; primary?: boolean },
  ): HTMLButtonElement;
  number(
    label: string,
    options: ControlOptions<number> & {
      min?: number;
      max?: number;
      step?: number;
      /** Adds a slider. It needs `min` and `max`. */
      slider?: boolean;
    },
  ): Control<number>;
  text(label: string, options: ControlOptions<string> & { placeholder?: string }): Control<string>;
  checkbox(label: string, options: ControlOptions<boolean>): Control<boolean>;
  select(
    label: string,
    options: ControlOptions<string> & { items: readonly { value: string; label: string }[] },
  ): Control<string>;
  /** Red, green and blue from 0 to 1, and also the opacity if the value has four numbers. */
  color(label: string, options: ControlOptions<number[]>): Control<number[]>;
  /** Two to four numbers next to each other. */
  vector(label: string, options: ControlOptions<number[]>): Control<number[]>;
  /** A label with an element of your own behind it. */
  row(label: string, element: HTMLElement): HTMLElement;
  /** Buttons and such next to each other. */
  buttons(...elements: HTMLElement[]): HTMLElement;
  /** Elements below a title that folds them. */
  group(title: string, ...elements: HTMLElement[]): HTMLElement;
  /** Dimmed text. */
  note(text: string): HTMLElement;
  icon(icon: Icon): SVGElement;
  /** Opens a menu at a point of the window, such as `event.clientX` and `event.clientY`. */
  menu(x: number, y: number, items: readonly MenuItem[]): void;
}

/** Remembers values for this user and this project. They are not part of the project. */
export interface Storage {
  /** What was set before, or the fallback. */
  get<T>(key: string, fallback: T): T;
  /** @param value Anything that JSON can have. `undefined` forgets it. */
  set(key: string, value: unknown): void;
}
