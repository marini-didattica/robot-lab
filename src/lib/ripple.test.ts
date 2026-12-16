import { describe, expect, test } from 'bun:test';
import { RIPPLE_STEP_MS, RippleField } from './ripple';

describe('RippleField', () => {
  test('uses a fixed simulation step', () => {
    expect(RIPPLE_STEP_MS).toBeGreaterThan(15);
    expect(RIPPLE_STEP_MS).toBeLessThan(18);
  });

  test('grows dimensions on resize and clears back to zero', () => {
    const field = new RippleField(20);
    field.resize(200, 100);

    expect(field.cols).toBeGreaterThanOrEqual(12);
    expect(field.rows).toBeGreaterThanOrEqual(7);

    field.impulse(100, 50, 1);
    expect(field.maxAbsHeight()).toBeGreaterThan(0);

    field.clear();
    expect(field.maxAbsHeight()).toBe(0);
  });

  test('an impulse produces a gradient pointing back toward its centre', () => {
    const field = new RippleField(20);
    field.resize(200, 200);
    field.impulse(100, 100, 1, 3);

    const right = field.gradient(130, 100);
    const left = field.gradient(70, 100);

    expect(right.x).toBeLessThan(0);
    expect(left.x).toBeGreaterThan(0);
    expect(field.gradient(100, 100).x).toBeCloseTo(0, 5);
  });

  test('waves travel away from the impulse and eventually settle', () => {
    const field = new RippleField(20);
    field.resize(500, 200);
    field.impulse(250, 100, 2, 3);

    const farBefore = Math.abs(field.gradient(360, 100).x);
    for (let step = 0; step < 8; step += 1) field.step();
    const farAfter = Math.abs(field.gradient(360, 100).x);

    expect(farBefore).toBeGreaterThan(0);
    expect(farAfter).toBeGreaterThan(farBefore * 2);

    for (let step = 0; step < 1200; step += 1) field.step();
    expect(field.maxAbsHeight()).toBeLessThan(0.02);
  });

  test('stays finite with repeated impulses at the same point', () => {
    const field = new RippleField(16);
    field.resize(160, 160);

    for (let step = 0; step < 600; step += 1) {
      if (step % 3 === 0) field.impulse(80, 80, 4, 4);
      field.step();
    }

    expect(Number.isFinite(field.maxAbsHeight())).toBe(true);
    expect(field.maxAbsHeight()).toBeLessThanOrEqual(4);
  });

  test('samples outside the viewport without throwing', () => {
    const field = new RippleField(20);
    field.resize(100, 80);

    expect(() => field.gradient(-100, -100)).not.toThrow();
    expect(() => field.gradient(900, 900)).not.toThrow();
  });
});
