import type { Easel, SceneObject, ToolPointer, Vec3 } from './easel';
import { rectBetween, touches, type Point, type Rect } from './marquee';

export type Line = [Vec3, Vec3];

const SELECTED = '#ff9926';
const HOVERED = '#4aa3ff';
/** How far the mouse has to move before it is not a click any more, in pixels. */
const CLICK = 4;

const ICON =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linejoin="round"><path d="M3.5 1.5v11.25l3-2.75 2 4.5 2-.9-2-4.4 4.25-.2z"/></svg>';

export interface Selectable {
  /** The block that an object is, or is a piece of. */
  blockOf(id: string): SceneObject | null;
  allBlocks(): SceneObject[];
  /** The lines around a block, in the world. */
  outlineOf(block: SceneObject): Line[];
}

/** Adds the tool that selects whole blocks, where a click in Easel selects one of their pieces. */
export function addSelectTool(
  { scene, sceneView }: Easel,
  { blockOf, allBlocks, outlineOf }: Selectable,
): void {
  let hovered: string | null = null;
  let pressed: Point | null = null;
  /** Where the mouse was dragged, and the blocks that this touches. */
  let dragged: { rect: Rect; inside: string[] } | null = null;

  /** Drawing asks for them in every frame. */
  const outlines = new Map<string, Line[]>();
  for (const event of ['changed', 'opened'] as const) scene.on(event, () => outlines.clear());
  const linesAround = (id: string): Line[] => {
    let lines = outlines.get(id);
    if (!lines) {
      const block = scene.get(id);
      lines = block ? outlineOf(block) : [];
      // A mesh that is not loaded yet has none.
      if (lines.length > 0) outlines.set(id, lines);
    }
    return lines;
  };

  let marquee: HTMLElement | null = null;
  const showMarquee = ({ min, max }: Rect): void => {
    if (!marquee) {
      marquee = document.createElement('div');
      marquee.style.cssText =
        'position: absolute; box-sizing: border-box; pointer-events: none; border: 1px solid var(--accent); background: color-mix(in srgb, var(--accent) 16%, transparent)';
      sceneView.element.append(marquee);
    }
    Object.assign(marquee.style, {
      left: `${min.x}px`,
      top: `${min.y}px`,
      width: `${max.x - min.x}px`,
      height: `${max.y - min.y}px`,
    });
  };
  const release = (): void => {
    marquee?.remove();
    [pressed, dragged, marquee] = [null, null, null];
  };
  const leave = (): void => {
    hovered = null;
  };
  /** The tool is not told when the mouse leaves the view, such as to the Inspector. */
  const view = (): HTMLElement => sceneView.app.graphicsDevice.canvas;
  const stop = (): void => {
    release();
    leave();
    view().removeEventListener('pointerleave', leave);
  };

  const blockUnder = (pointer: ToolPointer): string | null => {
    const hit = pointer.hit();
    return hit && (blockOf(hit.id)?.id ?? null);
  };
  /** What is selected, with whole blocks instead of their pieces. */
  const selected = (): string[] => [...new Set(scene.selection.map((id) => blockOf(id)?.id ?? id))];
  const blocksIn = (rect: Rect): string[] =>
    allBlocks()
      .filter(({ id }) => sceneView.entityOf(id)?.enabled ?? true)
      .map(({ id }) => id)
      .filter((id) => {
        const points = linesAround(id)
          .flat()
          .map((point) => sceneView.toScreen(point));
        return touches(
          rect,
          points.filter((point) => point !== null),
        );
      });

  sceneView.addTool({
    id: 'select',
    title: 'Select',
    icon: ICON,
    shortcut: 'Q',
    cursor: 'default',
    hint: 'Click a block, cylinder, stairs or slope to select all of it, or drag a rectangle over several. Ctrl adds or removes. Change them in the Inspector. Esc stops.',
    activate: () => view().addEventListener('pointerleave', leave),
    pointerDown: ({ x, y }) => {
      release();
      pressed = { x, y };
    },
    pointerMove: (pointer) => {
      if (!pointer.isDown || !pressed) {
        hovered = blockUnder(pointer);
        return;
      }
      if (!dragged && Math.hypot(pointer.x - pressed.x, pointer.y - pressed.y) <= CLICK) return;
      const rect = rectBetween(pressed, pointer);
      dragged = { rect, inside: blocksIn(rect) };
      hovered = null;
      showMarquee(rect);
    },
    pointerUp: (pointer) => {
      const inside = dragged?.inside;
      const isClick = pressed !== null && !dragged;
      release();
      const isAdding = pointer.ctrl || pointer.shift;
      if (inside) {
        scene.select(isAdding ? [...new Set([...selected(), ...inside])] : inside);
      } else if (isClick) {
        const id = blockUnder(pointer);
        if (!isAdding) scene.select(id === null ? [] : [id]);
        else if (id !== null) {
          const others = selected().filter((other) => other !== id);
          scene.select(others.length < selected().length ? others : [...others, id]);
        }
      }
    },
    cancel: release,
    deactivate: stop,
    draw: (draw) => {
      const chosen = selected().filter((id) => blockOf(id));
      const hinted = [...(dragged?.inside ?? []), ...(hovered === null ? [] : [hovered])];
      for (const id of hinted.filter((other) => !chosen.includes(other))) {
        for (const [from, to] of linesAround(id)) draw.line(from, to, HOVERED);
      }
      for (const id of chosen) {
        for (const [from, to] of linesAround(id)) draw.line(from, to, SELECTED);
      }
    },
  });
}
