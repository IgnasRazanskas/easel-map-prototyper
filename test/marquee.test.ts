import { expect, it } from 'vitest';
import { rectBetween, touches } from '../editor/marquee';

it('knows what a rectangle touches, not only what is around it', () => {
  const diamond = [
    { x: 0, y: -10 },
    { x: 10, y: 0 },
    { x: 0, y: 10 },
    { x: -10, y: 0 },
    { x: 0, y: 0 },
  ];
  const at = (x: number, y: number) => rectBetween({ x: x + 2, y: y + 2 }, { x, y });
  expect(touches(at(-1, -1), diamond)).toBe(true);
  expect(touches(at(4, 4), diamond)).toBe(true);
  // In the corner of the box around it.
  expect(touches(at(7, 7), diamond)).toBe(false);
  expect(touches(at(-10, 7), diamond)).toBe(false);
  expect(touches(rectBetween({ x: -50, y: -50 }, { x: 50, y: 50 }), diamond)).toBe(true);
  expect(touches(at(0, 0), [])).toBe(false);
});
