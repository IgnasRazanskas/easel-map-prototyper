import type { Control, Easel, SceneObject } from './easel';
import type { Edits, Values } from './edits';
import type { Size } from './forms';

/** The slider goes from `min` to `max`, but more can be typed. */
const FIELDS: Record<Size, { label: string; tip: string; min: number; max: number; step: number }> =
  {
    width: {
      label: 'Width',
      tip: 'From side to side, in metres. Of a block, this is along its X.',
      min: 0.1,
      max: 10,
      step: 0.1,
    },
    height: {
      label: 'Height',
      tip: 'In metres. The bottom stays where it is.',
      min: 0.1,
      max: 10,
      step: 0.1,
    },
    depth: {
      label: 'Depth',
      tip: 'In metres, along the Z of the block',
      min: 0.1,
      max: 10,
      step: 0.1,
    },
    radius: {
      label: 'Radius',
      tip: 'From the middle to the side, in metres. Holes keep their size.',
      min: 0.05,
      max: 5,
      step: 0.05,
    },
    length: {
      label: 'Length',
      tip: 'From the foot to the upper edge, in metres. The upper edge stays where it is.',
      min: 0.1,
      max: 10,
      step: 0.1,
    },
    stepHeight: {
      label: 'Step Height',
      tip: 'The most that a step rises, in metres. The number of steps changes, and not the height of the stairs.',
      min: 0.02,
      max: 1,
      step: 0.01,
    },
    stepDepth: {
      label: 'Step Depth',
      tip: 'From the front of a step to its back, in metres. The upper edge of the stairs stays where it is.',
      min: 0.05,
      max: 1,
      step: 0.01,
    },
  };

const NAMES: Record<Values['kind'], [one: string, more: string]> = {
  block: ['block', 'blocks'],
  cylinder: ['cylinder', 'cylinders'],
  stairs: ['stairs', 'stairs'],
  slope: ['slope', 'slopes'],
  mesh: ['mesh', 'meshes'],
  other: ['other object', 'other objects'],
};

/** What is behind a value that differs between objects. The controls of Easel show it as “—”. */
const MIXED_NUMBER = NaN;
const MIXED_CHECK = undefined as unknown as boolean;

export interface PropertiesOptions {
  /** The selected blocks. Those that were deleted meanwhile are left out. */
  blocks(): SceneObject[];
  /** A button that shows a material and lets the user choose another one. */
  materialButton(value: string | null, choose: (path: string) => void): HTMLElement;
  /** Text about a single block. */
  describe(block: SceneObject): string;
}

/** Adds fields for what all selected blocks have in common. @returns What takes them away. */
export function mountProperties(
  { scene, ui }: Easel,
  edits: Edits,
  element: HTMLElement,
  { blocks, materialButton, describe }: PropertiesOptions,
): () => void {
  const container = document.createElement('div');
  element.append(container);
  /** Shows other values in the fields that are there. */
  let refresh: (values: Values[]) => void = () => undefined;
  /** Which fields are there. */
  let shown = '';

  const ids = (): string[] => blocks().map(({ id }) => id);

  function build(values: Values[]): void {
    const note = ui.note('');
    const parts: HTMLElement[] = [note];
    const updates: ((values: Values[]) => void)[] = [
      (next) => {
        const [only, ...others] = blocks();
        note.textContent = only && others.length === 0 ? describe(only) : summaryOf(next);
      },
    ];
    for (const size of sizesOfAll(values)) {
      const field = sizeField(size);
      parts.push(field.element);
      updates.push((next) => field.show(sharedSize(next, size)));
    }
    const sized = values.filter(hasSizes);
    if (sized.length > 0 && sized.every(({ solid }) => solid !== undefined)) {
      const solid = ui.checkbox('Solid Stairs', {
        value: false,
        tip: 'Fills the space below the steps',
        onChange: (value) => {
          edits.set(ids(), 'solid', value);
          finish();
        },
      });
      parts.push(solid.element);
      updates.push((next) => {
        solid.value = shared(next.filter(hasSizes).map((v) => v.solid)) ?? MIXED_CHECK;
      });
    }
    if (values.some(hasPieces)) {
      const material = document.createElement('div');
      let path: string | null | undefined;
      const collision = ui.checkbox('Collision', {
        value: false,
        tip: 'Gives all pieces a collider, or none',
        onChange: (value) => edits.setCollision(ids(), value),
      });
      parts.push(material, collision.element);
      updates.push((next) => {
        const own = next.filter(hasPieces);
        collision.value = shared(own.map((v) => v.collision)) ?? MIXED_CHECK;
        const before = path;
        path = shared(own.map((v) => v.material)) ?? null;
        if (path === before) return;
        const button = materialButton(path, (chosen) => edits.setMaterial(ids(), chosen));
        material.replaceChildren(ui.row('Material', button));
      });
    }
    const fixed = values.length - sized.length;
    if (fixed > 0) parts.push(ui.note(fixedText(fixed, values)));
    container.replaceChildren(...parts);
    refresh = (next) => updates.forEach((show) => show(next));
  }

  /**
   * A number with a slider. That of Easel would also limit what can be typed to its own range.
   */
  function sizeField(size: Size): { element: HTMLElement; show(value: number): void } {
    const { label, tip, min, max, step } = FIELDS[size];
    const slider = document.createElement('input');
    Object.assign(slider, {
      type: 'range',
      min: String(min),
      max: String(max),
      step: String(step),
    });
    slider.ariaLabel = `${label} slider`;
    slider.style.cssText = 'flex: 1; min-width: 0; margin: 0; accent-color: var(--accent)';
    const slideTo = (value: number): void => {
      const isMore = value > Number(slider.max);
      if (isMore) slider.max = String(Math.ceil(value / max) * max);
      slider.value = String(Number.isNaN(value) ? min : value);
    };
    const change = (value: number): void => edits.set(ids(), size, value);
    const number: Control<number> = ui.number(label, {
      value: MIXED_NUMBER,
      min,
      step,
      tip,
      onChange: (value) => {
        slideTo(value);
        change(value);
      },
    });
    slider.addEventListener('input', () => {
      number.value = Number(slider.value);
      change(number.value);
    });
    const input = number.element.querySelector('input');
    if (input) {
      const both = document.createElement('div');
      both.style.cssText = 'display: flex; align-items: center; gap: 6px; min-width: 0';
      input.replaceWith(both);
      input.style.width = '48px';
      both.append(slider, input);
    }
    return {
      element: number.element,
      show: (value) => {
        number.value = value;
        slideTo(value);
      },
    };
  }

  function update(): void {
    // What the user drags or types is already in the fields.
    if (edits.isEditing && shown !== '') return;
    const values = blocks().map((block) => edits.valuesOf(block));
    if (values.length === 0) return;
    const wanted = JSON.stringify([
      sizesOfAll(values),
      values.map((v) => [v.kind, hasSizes(v), hasPieces(v)]),
    ]);
    if (wanted !== shown) build(values);
    shown = wanted;
    refresh(values);
  }

  function finish(): void {
    void edits.finish().then(update);
  }

  update();
  // A new file lets Easel show the Inspector again, before the pieces have it.
  if (edits.isEditing) finish();
  const listener = scene.on('changed', update);
  // The end of typing and of dragging a slider, also back to where it was.
  for (const event of ['change', 'focusout'] as const) container.addEventListener(event, finish);
  container.addEventListener('pointerup', (event) => {
    if ((event.target as HTMLInputElement).type === 'range') finish();
  });
  return () => {
    listener.remove();
    void edits.finish();
  };
}

const hasSizes = ({ sizes }: Values): boolean => Object.keys(sizes).length > 0;
const hasPieces = ({ kind }: Values): boolean => kind !== 'mesh';

/** The sizes that all objects have, except for those without any. */
function sizesOfAll(values: readonly Values[]): Size[] {
  const sized = values.filter(hasSizes);
  if (sized.length === 0) return [];
  return (Object.keys(FIELDS) as Size[]).filter((size) =>
    sized.every(({ sizes }) => size in sizes),
  );
}

function sharedSize(values: readonly Values[], size: Size): number {
  return shared(values.filter(hasSizes).map(({ sizes }) => sizes[size])) ?? MIXED_NUMBER;
}

/** The value that all have, or undefined if they differ. */
function shared<T>(values: readonly T[]): T | undefined {
  return values.every((value) => value === values[0]) ? values[0] : undefined;
}

/** Such as `4 blocks, 1 cylinder`. */
function summaryOf(values: readonly Values[]): string {
  const kinds = new Set(values.map(({ kind }) => kind));
  return [...kinds]
    .map((kind) => {
      const count = values.filter((value) => value.kind === kind).length;
      return `${count} ${NAMES[kind][count === 1 ? 0 : 1]}`;
    })
    .join(', ');
}

function fixedText(count: number, values: readonly Values[]): string {
  const why = 'One mesh, and stairs with cutouts, have no sizes to change.';
  return count === values.length ? why : `${count} of these cannot be resized. ${why}`;
}
