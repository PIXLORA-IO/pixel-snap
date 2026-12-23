import { describe, expect, it } from 'vitest';
import { snapToGrid, upscaleNearest } from '../src/index';
import { fillRect, getPixel, makeImage, setPixel, type RGBA } from './helpers';

const RED: RGBA = [255, 0, 0, 255];
const GREEN: RGBA = [0, 255, 0, 255];
const BLUE: RGBA = [0, 0, 255, 255];
const CLEAR: RGBA = [0, 0, 0, 0];

describe('snapToGrid', () => {
  it('collapses crisp blocks in majority mode', () => {
    const image = makeImage(8, 8);
    fillRect(image, 0, 0, 4, 4, RED);
    fillRect(image, 4, 0, 4, 4, GREEN);
    fillRect(image, 0, 4, 4, 4, BLUE);
    fillRect(image, 4, 4, 4, 4, [255, 255, 255, 255]);

    const snapped = snapToGrid(image, { gridSize: 4 });
    expect(snapped.width).toBe(2);
    expect(snapped.height).toBe(2);
    expect(getPixel(snapped, 0, 0)).toEqual(RED);
    expect(getPixel(snapped, 1, 0)).toEqual(GREEN);
    expect(getPixel(snapped, 0, 1)).toEqual(BLUE);
    expect(getPixel(snapped, 1, 1)).toEqual([255, 255, 255, 255]);
  });

  it('picks the modal color and ignores minority stray pixels in majority mode', () => {
    const image = makeImage(4, 4, RED);
    setPixel(image, 0, 0, BLUE);
    setPixel(image, 1, 0, BLUE);
    setPixel(image, 2, 0, BLUE);
    setPixel(image, 3, 0, BLUE);
    setPixel(image, 0, 1, BLUE);
    setPixel(image, 1, 1, GREEN);

    const snapped = snapToGrid(image, { gridSize: 4, mode: 'majority' });
    expect(snapped.width).toBe(1);
    expect(getPixel(snapped, 0, 0)).toEqual(RED);
  });

  it('groups near-identical colors into a stable modal color', () => {
    const image = makeImage(4, 4);
    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < 4; x += 1) {
        if (y < 3) {
          setPixel(image, x, y, [250 + (x % 2), 10 + (y % 2), 10, 255]);
        } else {
          setPixel(image, x, y, BLUE);
        }
      }
    }
    const snapped = snapToGrid(image, { gridSize: 4 });
    const [r, g, b, a] = getPixel(snapped, 0, 0);
    expect(a).toBe(255);
    expect(r).toBeGreaterThanOrEqual(249);
    expect(r).toBeLessThanOrEqual(252);
    expect(g).toBeGreaterThanOrEqual(10);
    expect(g).toBeLessThanOrEqual(12);
    expect(b).toBe(10);
  });

  it('ignores transparent pixels unless the block is mostly transparent', () => {
    const mostlyOpaque = makeImage(4, 4, RED);
    for (let i = 0; i < 7; i += 1) {
      setPixel(mostlyOpaque, i, 3, [10, 20, 30, 0]);
    }
    const kept = snapToGrid(mostlyOpaque, { gridSize: 4 });
    expect(getPixel(kept, 0, 0)).toEqual(RED);

    const halfTransparent = makeImage(4, 4, RED);
    for (let x = 0; x < 4; x += 1) {
      setPixel(halfTransparent, x, 2, CLEAR);
      setPixel(halfTransparent, x, 3, CLEAR);
    }
    const cleared = snapToGrid(halfTransparent, { gridSize: 4 });
    expect(getPixel(cleared, 0, 0)).toEqual(CLEAR);

    const mostlyTransparent = makeImage(4, 4, RED);
    fillRect(mostlyTransparent, 0, 0, 4, 3, [10, 20, 30, 0]);
    setPixel(mostlyTransparent, 0, 3, RED);
    const gone = snapToGrid(mostlyTransparent, { gridSize: 4 });
    expect(getPixel(gone, 0, 0)).toEqual(CLEAR);
  });

  it('classifies pixels with the alpha threshold and emits hard alpha', () => {
    const soft = makeImage(4, 4, [200, 100, 50, 127]);
    expect(getPixel(snapToGrid(soft, { gridSize: 4 }), 0, 0)).toEqual(CLEAR);

    const solid = makeImage(4, 4, [200, 100, 50, 128]);
    expect(getPixel(snapToGrid(solid, { gridSize: 4 }), 0, 0)).toEqual([200, 100, 50, 255]);

    const lowered = makeImage(4, 4, [200, 100, 50, 100]);
    expect(getPixel(snapToGrid(lowered, { gridSize: 4, alphaThreshold: 100 }), 0, 0)).toEqual([
      200, 100, 50, 255,
    ]);
  });

  it('samples the block center in center mode', () => {
    const image = makeImage(4, 4, RED);
    // Even-sized blocks sample offset floor(size / 2) = 2.
    setPixel(image, 2, 2, BLUE);
    expect(getPixel(snapToGrid(image, { gridSize: 4, mode: 'center' }), 0, 0)).toEqual(BLUE);
    expect(getPixel(snapToGrid(image, { gridSize: 4, mode: 'majority' }), 0, 0)).toEqual(RED);

    const transparentCenter = makeImage(4, 4, RED);
    setPixel(transparentCenter, 2, 2, [255, 0, 0, 10]);
    expect(getPixel(snapToGrid(transparentCenter, { gridSize: 4, mode: 'center' }), 0, 0)).toEqual(
      CLEAR,
    );
  });

  it('keeps partial blocks at the right and bottom edges', () => {
    const image = makeImage(5, 4, RED);
    setPixel(image, 4, 0, GREEN);
    setPixel(image, 4, 1, GREEN);
    setPixel(image, 4, 2, GREEN);

    const snapped = snapToGrid(image, { gridSize: 4 });
    expect(snapped.width).toBe(2);
    expect(snapped.height).toBe(1);
    expect(getPixel(snapped, 0, 0)).toEqual(RED);
    // The partial block is 1x4: three green pixels and one red pixel.
    expect(getPixel(snapped, 1, 0)).toEqual(GREEN);

    const odd = makeImage(5, 5, BLUE);
    setPixel(odd, 4, 4, RED);
    const oddSnap = snapToGrid(odd, { gridSize: 4, mode: 'center' });
    expect(oddSnap.width).toBe(2);
    expect(oddSnap.height).toBe(2);
    expect(getPixel(oddSnap, 1, 1)).toEqual(RED);
  });

  it('supports integer nearest-neighbor upscale after snapping', () => {
    const image = makeImage(8, 8);
    fillRect(image, 0, 0, 4, 4, RED);
    fillRect(image, 4, 0, 4, 4, GREEN);
    fillRect(image, 0, 4, 4, 4, BLUE);
    fillRect(image, 4, 4, 4, 4, [255, 255, 255, 255]);

    const scaled = snapToGrid(image, { gridSize: 4, scale: 3 });
    expect(scaled.width).toBe(6);
    expect(scaled.height).toBe(6);
    for (let y = 0; y < 3; y += 1) {
      for (let x = 0; x < 3; x += 1) {
        expect(getPixel(scaled, x, y)).toEqual(RED);
        expect(getPixel(scaled, x + 3, y)).toEqual(GREEN);
        expect(getPixel(scaled, x, y + 3)).toEqual(BLUE);
        expect(getPixel(scaled, x + 3, y + 3)).toEqual([255, 255, 255, 255]);
      }
    }
  });

  it('uses gridSize 1 as an identity grid with alpha hardening', () => {
    const image = makeImage(2, 1);
    setPixel(image, 0, 0, [10, 20, 30, 200]);
    setPixel(image, 1, 0, [40, 50, 60, 50]);
    const snapped = snapToGrid(image, { gridSize: 1 });
    expect(snapped.width).toBe(2);
    expect(snapped.height).toBe(1);
    expect(getPixel(snapped, 0, 0)).toEqual([10, 20, 30, 255]);
    expect(getPixel(snapped, 1, 0)).toEqual(CLEAR);
    // Source is not mutated.
    expect(getPixel(image, 0, 0)).toEqual([10, 20, 30, 200]);
  });

  it('validates options', () => {
    const image = makeImage(4, 4, RED);
    expect(() => snapToGrid(image, { gridSize: 0 })).toThrow(RangeError);
    expect(() => snapToGrid(image, { gridSize: 1.5 })).toThrow(RangeError);
    expect(() => snapToGrid(image, { mode: 'nearest' as never })).toThrow(RangeError);
    expect(() => snapToGrid(image, { alphaThreshold: 256 })).toThrow(RangeError);
    expect(() => snapToGrid(image, { alphaThreshold: -1 })).toThrow(RangeError);
    expect(() => snapToGrid(image, { scale: 0 })).toThrow(RangeError);
  });
});

describe('upscaleNearest', () => {
  it('returns an independent copy for scale 1', () => {
    const image = makeImage(2, 2, RED);
    const copy = upscaleNearest(image, 1);
    expect(copy).toEqual(image);
    expect(copy).not.toBe(image);
    expect(copy.data).not.toBe(image.data);
  });

  it('replicates pixels by an integer factor', () => {
    const image = makeImage(2, 1);
    setPixel(image, 0, 0, RED);
    setPixel(image, 1, 0, BLUE);
    const scaled = upscaleNearest(image, 2);
    expect(scaled.width).toBe(4);
    expect(scaled.height).toBe(2);
    for (let y = 0; y < 2; y += 1) {
      expect(getPixel(scaled, 0, y)).toEqual(RED);
      expect(getPixel(scaled, 1, y)).toEqual(RED);
      expect(getPixel(scaled, 2, y)).toEqual(BLUE);
      expect(getPixel(scaled, 3, y)).toEqual(BLUE);
    }
  });

  it('rejects non-positive or fractional scales', () => {
    const image = makeImage(2, 2, RED);
    expect(() => upscaleNearest(image, 0)).toThrow(RangeError);
    expect(() => upscaleNearest(image, 1.5)).toThrow(RangeError);
  });
});
