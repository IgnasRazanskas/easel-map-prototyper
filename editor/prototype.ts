import type { StandardMaterial } from 'playcanvas';
import {
  applyLook,
  DEFAULT_LOOK,
  MAX_SIZE,
  MIN_SIZE,
  PROTOTYPE,
  PROTOTYPE_LOOK,
  readLook,
  removeLook,
  type Look,
} from '../game/prototype';
import type { Easel } from './easel';
import { rendererOf } from './pieces';

/** Light grey, so that the colors of the sides can be seen. It shines little, which would hide lines. */
const MATERIAL = {
  format: 'easel-material',
  version: 1,
  color: [0.82, 0.82, 0.82],
  gloss: 0.25,
};
/** Dragging a slider should not write a file for each step. */
const WRITE_AFTER = 400;
/** Objects get their material some time after they changed, when it is loaded. */
const LOOK_AGAIN = 250;
const MAX_LOOKS = 40;

export interface Prototype {
  /** Writes the material and its look, unless the project has them. */
  prepare(): Promise<void>;
}

/** The material of new pieces: its files, how the Scene view draws it, and its section in the sidebar. */
export function addPrototype({ assets, notify, onStop, scene, sceneView, ui }: Easel): Prototype {
  let look: Look = { ...DEFAULT_LOOK };
  /** The one that the Scene view draws with. */
  let shown: StandardMaterial | null = null;

  const has = (path: string): boolean => assets.list().some((file) => file.path === path);
  const writeLook = (): Promise<void> =>
    assets.write(PROTOTYPE_LOOK, `${JSON.stringify(look, null, 2)}\n`);

  async function prepare(): Promise<void> {
    // The look first: whoever finds the material can read it then.
    if (!has(PROTOTYPE_LOOK)) await writeLook();
    if (!has(PROTOTYPE)) await assets.write(PROTOTYPE, `${JSON.stringify(MATERIAL, null, 2)}\n`);
  }

  // --- In the Scene view --------------------------------------------------------------------------

  /** @returns The material, null if nothing has it, or undefined if it is not loaded yet. */
  function findMaterial(): StandardMaterial | null | undefined {
    let isUsed = false;
    for (const { id, components } of scene.objects()) {
      const materials = rendererOf(components)?.['materials'];
      if (!Array.isArray(materials) || !materials.includes(PROTOTYPE)) continue;
      isUsed = true;
      const drawn = sceneView.entityOf(id)?.render?.meshInstances ?? [];
      const found = drawn.find(({ material }) => material?.name === PROTOTYPE);
      if (found) return found.material as StandardMaterial;
    }
    return isUsed ? undefined : null;
  }

  let looks = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function show(): void {
    clearTimeout(timer);
    const material = findMaterial();
    if (material && material !== shown) {
      shown = material;
      applyLook(material, look);
    }
    if (material === undefined && ++looks < MAX_LOOKS) timer = setTimeout(show, LOOK_AGAIN);
  }
  const lookAgain = (): void => {
    looks = 0;
    clearTimeout(timer);
    // Once for many changes, such as those of a drag.
    timer = setTimeout(show);
  };

  // --- Its look -----------------------------------------------------------------------------------

  let writing: ReturnType<typeof setTimeout> | undefined;
  const write = (): void => {
    writing = undefined;
    // Without the material, it is written together with it.
    if (has(PROTOTYPE)) {
      writeLook().catch((error: unknown) => notify(`Could not save the look: ${String(error)}`));
    }
  };
  let isChanged = false;
  function change(changes: Partial<Look>): void {
    isChanged = true;
    look = readLook({ ...look, ...changes });
    if (shown) applyLook(shown, look);
    clearTimeout(writing);
    writing = setTimeout(write, WRITE_AFTER);
  }

  /** Shows the look in the section, if it is there. */
  let refresh = (): void => undefined;
  async function load(): Promise<void> {
    if (!has(PROTOTYPE_LOOK)) return;
    const saved = readLook(JSON.parse(await assets.readText(PROTOTYPE_LOOK)));
    if (isChanged) return;
    look = saved;
    if (shown) applyLook(shown, look);
    refresh();
  }

  sceneView.addSection({
    id: 'prototype',
    title: 'Prototype Material',
    mount: (element) => {
      const lines = ui.checkbox('Grid Lines', {
        value: look.lines,
        tip: 'Lines around each square, and thinner ones for each quarter of it',
        onChange: (value) => change({ lines: value }),
      });
      const size = ui.number('Square Size', {
        value: look.size,
        min: MIN_SIZE,
        max: MAX_SIZE,
        step: 0.05,
        tip: 'How wide and high a square of the material is, in metres. Blocks still snap to the Grid above.',
        onChange: (value) => change({ size: value }),
      });
      const numbers = ui.checkbox('Height Numbers', {
        value: look.numbers,
        tip: 'On walls, how many metres each line is above the ground, which is at a height of 0',
        onChange: (value) => change({ numbers: value }),
      });
      const colors = ui.number('Side Colors', {
        value: look.colors,
        min: 0,
        max: 1,
        step: 0.05,
        slider: true,
        tip: 'Tints each side like the axis that it points along: X red, Y green, Z blue. 0 is without.',
        onChange: (value) => change({ colors: value }),
      });
      element.append(lines.element, size.element, numbers.element, colors.element);
      refresh = () => {
        lines.value = look.lines;
        size.value = look.size;
        numbers.value = look.numbers;
        colors.value = look.colors;
      };
      return () => (refresh = () => undefined);
    },
  });

  load().catch(() =>
    notify(`${PROTOTYPE_LOOK} cannot be read, so the material has its default look.`),
  );
  lookAgain();
  scene.on('changed', lookAgain);
  scene.on('opened', lookAgain);
  onStop(() => {
    clearTimeout(timer);
    if (writing !== undefined) {
      clearTimeout(writing);
      write();
    }
    if (shown) removeLook(shown);
  });
  return { prepare };
}
