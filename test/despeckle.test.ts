import { describe, expect, it } from 'vitest';
import { despeckle, despeckleWithInfo } from '../src/index';
import { fillRect, getPixel, makeImage, setPixel, type RGBA } from './helpers';

const RED: RGBA = [255, 0, 0, 255];
const GREEN: RGBA = [0, 255, 0, 255];
const BLUE: RGBA = [0, 0, 255, 255];
const CLEAR: RGBA = [0, 0, 0, 0];

describe('despeckleWithInfo', () => {
  it('removes a lone isolated pixel on a transparent background', () => {
    const image = makeImage(5, 5);
    setPixel(image, 2, 2, RED);

    const result = despeckleWithInfo(image);
    expect(result.info.changed).toBe(1);
    expect(getPixel(result.image, 2, 2)).toEqual(CLEAR);
    // Input is never mutated.
    expect(getPixel(image, 2, 2)).toEqual(RED);
  });

  it('recolors an interior stray pixel with the averaged stable neighbor color', () => {
    const image = makeImage(3, 3, GREEN);
    setPixel(image, 1, 1, RED);

    const result = despeckleWithInfo(image);
    expect(result.info.changed).toBe(1);
    expect(getPixel(result.image, 1, 1)).toEqual(GREEN);

    // Neighboring pixels in the same 5-bit bucket average to their mean color.
    const varied = makeImage(3, 3, [200, 0, 0, 255]);
    setPixel(varied, 0, 0, [202, 2, 2, 255]);
    setPixel(varied, 1, 1, [10, 240, 10, 255]);
    const averaged = despeckleWithInfo(varied);
    expect(averaged.info.changed).toBe(1);
    // (7 * 200 + 202) / 8 = 200.25 -> 200; (7 * 0 + 2) / 8 = 0.25 -> 0.
    expect(getPixel(averaged.image, 1, 1)).toEqual([200, 0, 0, 255]);
  });

  it('preserves solid regions, 2x2 blobs, and thin lines with default 8-connectivity', () => {
    const solid = makeImage(3, 3, GREEN);
    expect(despeckleWithInfo(solid).info.changed).toBe(0);

    const blob = makeImage(5, 5);
    fillRect(blob, 1, 1, 2, 2, RED);
    const blobResult = despeckleWithInfo(blob);
    expect(blobResult.info.changed).toBe(0);
    expect(blobResult.image.data).toEqual(blob.data);

    const line = makeImage(6, 4);
    fillRect(line, 0, 2, 6, 1, RED);
    expect(despeckleWithInfo(line).info.changed).toBe(0);

    const diagonal = makeImage(5, 5);
    for (let i = 0; i < 5; i += 1) setPixel(diagonal, i, i, RED);
    const diagonalResult = despeckleWithInfo(diagonal);
    expect(diagonalResult.info.changed).toBe(0);
    expect(diagonalResult.image.data).toEqual(diagonal.data);
  });

  it('removes 2-pixel specks and erodes line tips with minNeighbors 2', () => {
    const speck = makeImage(4, 4);
    setPixel(speck, 1, 1, RED);
    setPixel(speck, 2, 1, RED);
    const speckResult = despeckleWithInfo(speck, { minNeighbors: 2 });
    expect(speckResult.info.changed).toBe(2);
    expect(getPixel(speckResult.image, 1, 1)).toEqual(CLEAR);
    expect(getPixel(speckResult.image, 2, 1)).toEqual(CLEAR);

    const line = makeImage(5, 4);
    fillRect(line, 0, 1, 4, 1, RED);
    const lineResult = despeckleWithInfo(line, { minNeighbors: 2 });
    expect(lineResult.info.changed).toBe(2);
    expect(getPixel(lineResult.image, 0, 1)).toEqual(CLEAR);
    expect(getPixel(lineResult.image, 1, 1)).toEqual(RED);
    expect(getPixel(lineResult.image, 2, 1)).toEqual(RED);
    expect(getPixel(lineResult.image, 3, 1)).toEqual(CLEAR);
  });

  it('removes diagonal lines with 4-connectivity', () => {
    const diagonal = makeImage(5, 5);
    for (let i = 0; i < 5; i += 1) setPixel(diagonal, i, i, RED);

    const result = despeckleWithInfo(diagonal, { connectivity: 4 });
    expect(result.info.changed).toBe(5);
    expect(result.image.data).toEqual(makeImage(5, 5).data);
  });

  it('breaks bucket count ties by the bucket closest to the orphan color', () => {
    const image = makeImage(7, 7);
    setPixel(image, 2, 2, RED);
    setPixel(image, 2, 3, RED);
    setPixel(image, 3, 2, RED);
    setPixel(image, 4, 4, BLUE);
    setPixel(image, 4, 3, BLUE);
    setPixel(image, 3, 4, BLUE);
    const own: RGBA = [100, 0, 160, 255];
    setPixel(image, 3, 3, own);

    const result = despeckleWithInfo(image);
    // 3 red vs 3 blue neighbors, 2 transparent; blue is closer to the orphan.
    expect(result.info.changed).toBe(1);
    expect(getPixel(result.image, 3, 3)).toEqual(BLUE);
    expect(getPixel(result.image, 2, 2)).toEqual(RED);
    expect(getPixel(result.image, 4, 4)).toEqual(BLUE);
  });

  it('clears orphans when transparent neighbors tie or outnumber opaque votes', () => {
    const image = makeImage(5, 5);
    // Orphan at (2,2) with two blue orthogonal neighbors and two transparent ones.
    setPixel(image, 0, 2, BLUE);
    setPixel(image, 1, 2, BLUE);
    setPixel(image, 2, 2, RED);
    setPixel(image, 3, 2, BLUE);
    setPixel(image, 4, 2, BLUE);

    const result = despeckleWithInfo(image, { connectivity: 4 });
    expect(result.info.changed).toBe(1);
    expect(getPixel(result.image, 2, 2)).toEqual(CLEAR);
    expect(getPixel(result.image, 1, 2)).toEqual(BLUE);
    expect(getPixel(result.image, 3, 2)).toEqual(BLUE);
  });

  it('peels one layer per pass and stops when a pass changes nothing', () => {
    const image = makeImage(4, 4);
    setPixel(image, 0, 0, RED);
    setPixel(image, 1, 0, RED);
    setPixel(image, 0, 1, RED);

    const onePass = despeckleWithInfo(image, { connectivity: 4, minNeighbors: 2 });
    expect(onePass.info.changed).toBe(2);
    expect(getPixel(onePass.image, 0, 0)).toEqual(RED);
    expect(getPixel(onePass.image, 1, 0)).toEqual(CLEAR);
    expect(getPixel(onePass.image, 0, 1)).toEqual(CLEAR);

    const twoPasses = despeckleWithInfo(image, {
      connectivity: 4,
      minNeighbors: 2,
      passes: 2,
    });
    expect(twoPasses.info.changed).toBe(3);
    expect(getPixel(twoPasses.image, 0, 0)).toEqual(CLEAR);

    const extraPasses = despeckleWithInfo(image, {
      connectivity: 4,
      minNeighbors: 2,
      passes: 5,
    });
    expect(extraPasses.info.changed).toBe(3);
  });

  it('leaves 1x1 images untouched because there are no neighbors to vote', () => {
    const image = makeImage(1, 1, RED);
    const result = despeckleWithInfo(image);
    expect(result.info.changed).toBe(0);
    expect(getPixel(result.image, 0, 0)).toEqual(RED);
    expect(result.image.data).not.toBe(image.data);
  });

  it('treats pixels below alphaThreshold as transparent', () => {
    const halo = makeImage(3, 3, [255, 0, 0, 50]);
    setPixel(halo, 1, 1, RED);

    const strict = despeckleWithInfo(halo);
    expect(strict.info.changed).toBe(1);
    expect(getPixel(strict.image, 1, 1)).toEqual(CLEAR);

    const inclusive = despeckleWithInfo(halo, { alphaThreshold: 10 });
    expect(inclusive.info.changed).toBe(0);
    expect(getPixel(inclusive.image, 1, 1)).toEqual(RED);
  });

  it('treats colors in the same 5-bit bucket as matching neighbors', () => {
    const image = makeImage(3, 3, [200, 100, 50, 255]);
    setPixel(image, 1, 1, [203, 102, 52, 255]);

    const result = despeckleWithInfo(image);
    expect(result.info.changed).toBe(0);
    expect(result.image.data).toEqual(image.data);
  });

  it('returns fresh copies and never mutates the source image', () => {
    const clean = makeImage(3, 3, GREEN);
    const result = despeckleWithInfo(clean);
    expect(result.image.data).not.toBe(clean.data);
    expect(result.info.changed).toBe(0);
    result.image.data[0] = 0;
    expect(getPixel(clean, 0, 0)).toEqual(GREEN);

    const stray = makeImage(5, 5);
    setPixel(stray, 2, 2, RED);
    const cleaned = despeckle(stray);
    expect(getPixel(cleaned, 2, 2)).toEqual(CLEAR);
    expect(getPixel(stray, 2, 2)).toEqual(RED);
  });

  it('validates input and options', () => {
    const image = makeImage(3, 3, GREEN);
    expect(() => despeckle(null as never)).toThrow(TypeError);
    expect(() => despeckleWithInfo(image, null as never)).toThrow(TypeError);
    expect(() => despeckleWithInfo(image, 42 as never)).toThrow(
      /despeckle options must be an object/,
    );
    expect(() => despeckleWithInfo(image, { minNeighbors: -1 })).toThrow(RangeError);
    expect(() => despeckleWithInfo(image, { minNeighbors: 9 })).toThrow(RangeError);
    expect(() => despeckleWithInfo(image, { minNeighbors: 1.5 })).toThrow(RangeError);
    expect(() => despeckleWithInfo(image, { connectivity: 6 as never })).toThrow(
      /connectivity must be 4 or 8/,
    );
    expect(() => despeckleWithInfo(image, { passes: 0 })).toThrow(RangeError);
    expect(() => despeckleWithInfo(image, { alphaThreshold: 300 })).toThrow(RangeError);

    const disabled = despeckleWithInfo(image, { minNeighbors: 0 });
    expect(disabled.info.changed).toBe(0);
    expect(disabled.image.data).toEqual(image.data);
    expect(disabled.image.data).not.toBe(image.data);
  });
});
