import { describe, expect, it } from 'vitest';
import { trim } from '../src/index';
import { fillRect, getPixel, makeImage, setPixel, type RGBA } from './helpers';

const RED: RGBA = [255, 0, 0, 255];
const CLEAR: RGBA = [0, 0, 0, 0];

describe('trim', () => {
  it('crops transparent borders and reports the crop offset', () => {
    const image = makeImage(5, 5);
    fillRect(image, 1, 2, 3, 2, RED);

    const result = trim(image);
    expect(result.trimmed).toBe(true);
    expect(result.x).toBe(1);
    expect(result.y).toBe(2);
    expect(result.width).toBe(3);
    expect(result.height).toBe(2);
    expect(result.image.width).toBe(3);
    expect(result.image.height).toBe(2);
    expect(getPixel(result.image, 0, 0)).toEqual(RED);
    expect(getPixel(result.image, 2, 1)).toEqual(RED);
    // Input is never mutated.
    expect(getPixel(image, 0, 0)).toEqual(CLEAR);
    expect(getPixel(image, 1, 2)).toEqual(RED);
  });

  it('keeps transparent padding around content and clamps to bounds', () => {
    const image = makeImage(5, 5);
    fillRect(image, 1, 2, 3, 2, RED);

    const padded = trim(image, { padding: 1 });
    expect(padded.trimmed).toBe(true);
    // Clamped by the left/top/bottom edges: x 0..4, y 1..4.
    expect(padded.x).toBe(0);
    expect(padded.y).toBe(1);
    expect(padded.width).toBe(5);
    expect(padded.height).toBe(4);
    expect(getPixel(padded.image, 0, 0)).toEqual(CLEAR);
    expect(getPixel(padded.image, 1, 1)).toEqual(RED);
    expect(getPixel(padded.image, 3, 2)).toEqual(RED);
    expect(getPixel(padded.image, 4, 3)).toEqual(CLEAR);

    const huge = trim(image, { padding: 10 });
    expect(huge.trimmed).toBe(false);
    expect(huge.x).toBe(0);
    expect(huge.y).toBe(0);
    expect(huge.width).toBe(5);
    expect(huge.height).toBe(5);
    expect(huge.image.data).toEqual(image.data);
  });

  it('returns fully transparent images unchanged as a copy', () => {
    const image = makeImage(3, 2);
    const result = trim(image);
    expect(result.x).toBe(0);
    expect(result.y).toBe(0);
    expect(result.width).toBe(3);
    expect(result.height).toBe(2);
    expect(result.trimmed).toBe(false);
    expect(result.image.data).not.toBe(image.data);
    expect(result.image.data).toEqual(image.data);
  });

  it('reports trimmed false when content already touches every edge', () => {
    const image = makeImage(2, 2, RED);
    const result = trim(image);
    expect(result.trimmed).toBe(false);
    expect(result.x).toBe(0);
    expect(result.y).toBe(0);
    expect(result.width).toBe(2);
    expect(result.height).toBe(2);
    expect(result.image.data).not.toBe(image.data);
    expect(result.image.data).toEqual(image.data);
  });

  it('uses alphaThreshold to decide which pixels count as content', () => {
    const image = makeImage(4, 4);
    setPixel(image, 0, 0, [255, 0, 0, 1]);
    setPixel(image, 2, 2, RED);

    const inclusive = trim(image);
    expect(inclusive.x).toBe(0);
    expect(inclusive.y).toBe(0);
    expect(inclusive.width).toBe(3);
    expect(inclusive.height).toBe(3);
    expect(inclusive.trimmed).toBe(true);

    const strict = trim(image, { alphaThreshold: 10 });
    expect(strict.x).toBe(2);
    expect(strict.y).toBe(2);
    expect(strict.width).toBe(1);
    expect(strict.height).toBe(1);
    expect(strict.trimmed).toBe(true);
    expect(getPixel(strict.image, 0, 0)).toEqual(RED);
  });

  it('validates input and options', () => {
    const image = makeImage(2, 2, RED);
    expect(() => trim(null as never)).toThrow(TypeError);
    expect(() => trim(image, null as never)).toThrow(TypeError);
    expect(() => trim(image, { padding: -1 })).toThrow(RangeError);
    expect(() => trim(image, { padding: 1.5 })).toThrow(RangeError);
    expect(() => trim(image, { alphaThreshold: 300 })).toThrow(RangeError);
  });
});
