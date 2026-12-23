import { describe, expect, it } from 'vitest';
import { addOutline, cleanAlpha } from '../src/index';
import { getPixel, makeImage, setPixel, type RGBA } from './helpers';

const RED: RGBA = [255, 0, 0, 255];
const CLEAR: RGBA = [0, 0, 0, 0];
const BLACK: RGBA = [0, 0, 0, 255];

describe('cleanAlpha', () => {
  it('snaps semi-transparent pixels at the default threshold of 128', () => {
    const image = makeImage(4, 1);
    setPixel(image, 0, 0, [10, 20, 30, 127]);
    setPixel(image, 1, 0, [40, 50, 60, 128]);
    setPixel(image, 2, 0, [70, 80, 90, 0]);
    setPixel(image, 3, 0, [100, 110, 120, 255]);

    const cleaned = cleanAlpha(image);
    expect(cleaned.width).toBe(4);
    expect(cleaned.height).toBe(1);
    expect(getPixel(cleaned, 0, 0)).toEqual(CLEAR);
    expect(getPixel(cleaned, 1, 0)).toEqual([40, 50, 60, 255]);
    expect(getPixel(cleaned, 2, 0)).toEqual(CLEAR);
    expect(getPixel(cleaned, 3, 0)).toEqual([100, 110, 120, 255]);
  });

  it('does not mutate the source image', () => {
    const image = makeImage(1, 1, [10, 20, 30, 127]);
    const cleaned = cleanAlpha(image);
    expect(getPixel(image, 0, 0)).toEqual([10, 20, 30, 127]);
    expect(getPixel(cleaned, 0, 0)).toEqual(CLEAR);
    expect(cleaned.data).not.toBe(image.data);
  });

  it('supports numeric and object threshold options', () => {
    const image = makeImage(3, 1);
    setPixel(image, 0, 0, [1, 2, 3, 99]);
    setPixel(image, 1, 0, [1, 2, 3, 100]);
    setPixel(image, 2, 0, [1, 2, 3, 200]);

    const numeric = cleanAlpha(image, 100);
    expect(getPixel(numeric, 0, 0)).toEqual(CLEAR);
    expect(getPixel(numeric, 1, 0)).toEqual([1, 2, 3, 255]);
    expect(getPixel(numeric, 2, 0)).toEqual([1, 2, 3, 255]);

    const object = cleanAlpha(image, { threshold: 200 });
    expect(getPixel(object, 1, 0)).toEqual(CLEAR);
    expect(getPixel(object, 2, 0)).toEqual([1, 2, 3, 255]);

    const defaults = cleanAlpha(image, {});
    expect(getPixel(defaults, 1, 0)).toEqual(CLEAR);
    expect(getPixel(defaults, 2, 0)).toEqual([1, 2, 3, 255]);
  });

  it('keeps fully transparent pixels transparent even at threshold 0', () => {
    const image = makeImage(3, 1);
    setPixel(image, 0, 0, [9, 9, 9, 0]);
    setPixel(image, 1, 0, [9, 8, 7, 1]);
    setPixel(image, 2, 0, [9, 8, 7, 255]);

    const zero = cleanAlpha(image, 0);
    expect(getPixel(zero, 0, 0)).toEqual(CLEAR);
    expect(getPixel(zero, 1, 0)).toEqual([9, 8, 7, 255]);
    expect(getPixel(zero, 2, 0)).toEqual([9, 8, 7, 255]);

    const max = cleanAlpha(image, { threshold: 255 });
    expect(getPixel(max, 0, 0)).toEqual(CLEAR);
    expect(getPixel(max, 1, 0)).toEqual(CLEAR);
    expect(getPixel(max, 2, 0)).toEqual([9, 8, 7, 255]);
  });

  it('validates thresholds and options', () => {
    const image = makeImage(1, 1, RED);
    expect(() => cleanAlpha(image, 256)).toThrow(RangeError);
    expect(() => cleanAlpha(image, -1)).toThrow(RangeError);
    expect(() => cleanAlpha(image, 1.5)).toThrow(RangeError);
    expect(() => cleanAlpha(image, { threshold: 300 })).toThrow(RangeError);
    expect(() => cleanAlpha(image, { threshold: 1.5 })).toThrow(RangeError);
    expect(() => cleanAlpha(image, { threshold: '128' as never })).toThrow(RangeError);
    expect(() => cleanAlpha(image, '128' as never)).toThrow(TypeError);
    expect(() => cleanAlpha(image, null as never)).toThrow(TypeError);
  });
});

describe('addOutline', () => {
  it('adds a 4-way outline around a single pixel', () => {
    const image = makeImage(3, 3);
    setPixel(image, 1, 1, RED);

    const outlined = addOutline(image, '#141013', 4);
    expect(outlined.width).toBe(3);
    expect(outlined.height).toBe(3);
    expect(getPixel(outlined, 1, 1)).toEqual(RED);
    expect(getPixel(outlined, 1, 0)).toEqual([20, 16, 19, 255]);
    expect(getPixel(outlined, 0, 1)).toEqual([20, 16, 19, 255]);
    expect(getPixel(outlined, 2, 1)).toEqual([20, 16, 19, 255]);
    expect(getPixel(outlined, 1, 2)).toEqual([20, 16, 19, 255]);
    expect(getPixel(outlined, 0, 0)).toEqual(CLEAR);
    expect(getPixel(outlined, 2, 0)).toEqual(CLEAR);
    expect(getPixel(outlined, 0, 2)).toEqual(CLEAR);
    expect(getPixel(outlined, 2, 2)).toEqual(CLEAR);

    // Source image is untouched.
    expect(getPixel(image, 1, 0)).toEqual(CLEAR);
  });

  it('adds an 8-way outline including diagonal neighbors', () => {
    const image = makeImage(3, 3);
    setPixel(image, 1, 1, RED);

    const outlined = addOutline(image, '#000000', 8);
    expect(getPixel(outlined, 1, 1)).toEqual(RED);
    for (let y = 0; y < 3; y += 1) {
      for (let x = 0; x < 3; x += 1) {
        if (x === 1 && y === 1) continue;
        expect(getPixel(outlined, x, y), `${x},${y}`).toEqual(BLACK);
      }
    }
  });

  it('accepts hex shorthand, 8-digit hex, and RGB objects', () => {
    const image = makeImage(1, 1, RED);
    const short = addOutline(image, '#fff', 4, true);
    expect(getPixel(short, 1, 0)).toEqual([255, 255, 255, 255]);

    const withAlpha = addOutline(image, '#ff000080', 4, true);
    expect(getPixel(withAlpha, 1, 0)).toEqual(RED);

    const noHash = addOutline(image, '00ff00', 4, true);
    expect(getPixel(noHash, 1, 0)).toEqual([0, 255, 0, 255]);

    const object = addOutline(image, { r: 10.4, g: 20.6, b: 30 }, 4, true);
    expect(getPixel(object, 1, 0)).toEqual([10, 21, 30, 255]);
  });

  it('never overwrites existing solid pixels', () => {
    const image = makeImage(2, 1);
    setPixel(image, 0, 0, RED);
    setPixel(image, 1, 0, [0, 255, 0, 255]);

    const outlined = addOutline(image, { r: 10, g: 20, b: 30 }, 4, true);
    expect(outlined.width).toBe(4);
    expect(outlined.height).toBe(3);
    expect(getPixel(outlined, 1, 1)).toEqual(RED);
    expect(getPixel(outlined, 2, 1)).toEqual([0, 255, 0, 255]);

    const outline: RGBA = [10, 20, 30, 255];
    expect(getPixel(outlined, 0, 1)).toEqual(outline);
    expect(getPixel(outlined, 1, 0)).toEqual(outline);
    expect(getPixel(outlined, 2, 0)).toEqual(outline);
    expect(getPixel(outlined, 3, 1)).toEqual(outline);
    expect(getPixel(outlined, 1, 2)).toEqual(outline);
    expect(getPixel(outlined, 2, 2)).toEqual(outline);

    expect(getPixel(outlined, 0, 0)).toEqual(CLEAR);
    expect(getPixel(outlined, 3, 0)).toEqual(CLEAR);
    expect(getPixel(outlined, 0, 2)).toEqual(CLEAR);
    expect(getPixel(outlined, 3, 2)).toEqual(CLEAR);
  });

  it('does not chain outward from freshly drawn outline pixels', () => {
    const image = makeImage(5, 5);
    setPixel(image, 2, 2, RED);

    const outlined = addOutline(image, '#000000', 8);
    expect(getPixel(outlined, 1, 1)).toEqual(BLACK);
    expect(getPixel(outlined, 3, 3)).toEqual(BLACK);
    expect(getPixel(outlined, 2, 0)).toEqual(CLEAR);
    expect(getPixel(outlined, 0, 2)).toEqual(CLEAR);
    expect(getPixel(outlined, 4, 2)).toEqual(CLEAR);
    expect(getPixel(outlined, 2, 4)).toEqual(CLEAR);
  });

  it('clips outlines at the canvas edge by default', () => {
    const image = makeImage(2, 2);
    setPixel(image, 0, 0, RED);

    const outlined = addOutline(image, '#000000', 4);
    expect(outlined.width).toBe(2);
    expect(outlined.height).toBe(2);
    expect(getPixel(outlined, 0, 0)).toEqual(RED);
    expect(getPixel(outlined, 1, 0)).toEqual(BLACK);
    expect(getPixel(outlined, 0, 1)).toEqual(BLACK);
    expect(getPixel(outlined, 1, 1)).toEqual(CLEAR);

    const onePixel = addOutline(makeImage(1, 1, RED), '#000000', 4);
    expect(onePixel.width).toBe(1);
    expect(onePixel.height).toBe(1);
    expect(getPixel(onePixel, 0, 0)).toEqual(RED);
  });

  it('pads the canvas by 1px on every side when expand is true', () => {
    const image = makeImage(1, 1, RED);

    const expanded4 = addOutline(image, '#000000', 4, true);
    expect(expanded4.width).toBe(3);
    expect(expanded4.height).toBe(3);
    expect(getPixel(expanded4, 1, 1)).toEqual(RED);
    expect(getPixel(expanded4, 1, 0)).toEqual(BLACK);
    expect(getPixel(expanded4, 0, 1)).toEqual(BLACK);
    expect(getPixel(expanded4, 2, 1)).toEqual(BLACK);
    expect(getPixel(expanded4, 1, 2)).toEqual(BLACK);
    expect(getPixel(expanded4, 0, 0)).toEqual(CLEAR);
    expect(getPixel(expanded4, 2, 2)).toEqual(CLEAR);

    const expanded8 = addOutline(image, '#000000', 8, true);
    for (let y = 0; y < 3; y += 1) {
      for (let x = 0; x < 3; x += 1) {
        if (x === 1 && y === 1) continue;
        expect(getPixel(expanded8, x, y), `${x},${y}`).toEqual(BLACK);
      }
    }

    // Source stays 1x1.
    expect(image.width).toBe(1);
    expect(image.height).toBe(1);
  });

  it('treats only pixels with alpha >= 128 as solid', () => {
    const semiTransparent = makeImage(3, 3);
    setPixel(semiTransparent, 1, 1, [255, 0, 0, 127]);

    const notSolid = addOutline(semiTransparent, '#000000', 4);
    expect(getPixel(notSolid, 1, 1)).toEqual([255, 0, 0, 127]);
    expect(getPixel(notSolid, 1, 0)).toEqual(CLEAR);
    expect(getPixel(notSolid, 0, 1)).toEqual(CLEAR);
    expect(getPixel(notSolid, 2, 1)).toEqual(CLEAR);
    expect(getPixel(notSolid, 1, 2)).toEqual(CLEAR);

    const thresholdSolid = makeImage(3, 3);
    setPixel(thresholdSolid, 1, 1, [255, 0, 0, 128]);
    const outlined = addOutline(thresholdSolid, '#000000', 4);
    expect(getPixel(outlined, 1, 1)).toEqual([255, 0, 0, 128]);
    expect(getPixel(outlined, 1, 0)).toEqual(BLACK);
  });

  it('validates mode, expand, color, and image inputs', () => {
    const image = makeImage(1, 1, RED);
    expect(() => addOutline(image, '#000000', 6 as never)).toThrow(RangeError);
    expect(() => addOutline(image, '#000000', 4, 'yes' as never)).toThrow(TypeError);
    expect(() => addOutline(image, '#12')).toThrow(/Invalid hex color/);
    expect(() => addOutline(image, { r: -1, g: 0, b: 0 })).toThrow(RangeError);
    expect(() => addOutline({ width: 0, height: 1, data: new Uint8ClampedArray(0) }, '#000000')).toThrow(
      RangeError,
    );
  });
});
