import { describe, expect, it } from 'vitest';
import { computeFit } from '../fitView';

const canvas = { width: 1000, height: 800 };
const insets = { top: 100, right: 300, bottom: 60, left: 100 };

/** Where a diagram point lands on screen for a given viewbox. */
const onScreen = (box: { x: number; y: number; width: number }, x: number, y: number) => {
  const scale = canvas.width / box.width;
  return { x: (x - box.x) * scale, y: (y - box.y) * scale, scale };
};

describe('computeFit', () => {
  it('keeps the whole diagram clear of the floating panels', () => {
    const box = computeFit({ x: -50, y: 20, width: 3000, height: 1000 }, canvas, insets)!;
    const topLeft = onScreen(box, -50, 20);
    const bottomRight = onScreen(box, 2950, 1020);
    expect(topLeft.x).toBeGreaterThanOrEqual(insets.left - 1e-6);
    expect(topLeft.y).toBeGreaterThanOrEqual(insets.top - 1e-6);
    expect(bottomRight.x).toBeLessThanOrEqual(canvas.width - insets.right + 1e-6);
    expect(bottomRight.y).toBeLessThanOrEqual(canvas.height - insets.bottom + 1e-6);
  });

  it('does not blow up a small diagram, and centres it in the free area', () => {
    const box = computeFit({ x: 0, y: 0, width: 40, height: 40 }, canvas, insets)!;
    const centre = onScreen(box, 20, 20);
    expect(centre.scale).toBeCloseTo(1.25);
    expect(centre.x).toBeCloseTo(400);
    expect(centre.y).toBeCloseTo(420);
  });

  it('returns null when there is nothing to fit, or no room', () => {
    expect(computeFit({ x: 0, y: 0, width: 0, height: 0 }, canvas, insets)).toBeNull();
    expect(computeFit({ x: 0, y: 0, width: 10, height: 10 }, { width: 0, height: 0 }, insets)).toBeNull();
    expect(computeFit({ x: NaN, y: 0, width: NaN, height: 10 }, canvas, insets)).toBeNull();
  });
});
