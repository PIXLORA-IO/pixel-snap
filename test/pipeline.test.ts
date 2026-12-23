import { describe, expect, it } from 'vitest';
import { pixelSnap, pixelSnapWithInfo } from '../src/index';
import { fillRect, getPixel, makeImage, setPixel, type RGBA } from './helpers';

const RED: RGBA = [255, 0, 0, 255];
const GREEN: RGBA = [0, 255, 0, 255];
const BLUE: RGBA = [0, 0, 255, 255];
const WHITE: RGBA = [255, 255, 255, 255];
const BLACK: RGBA = [0, 0, 0, 255];
const CLEAR: RGBA = [0, 0, 0, 0];

/** 3x3 grid of 4px blocks with only the center block opaque. */
function makeCenterBlock(): ReturnType<typeof makeImage> {
  const image = makeImage(12, 12);
  fillRect(image, 4, 4, 4, 4, RED);
  return image;
}

function makeQuadrantImage(blockSize: number): ReturnType<typeof makeImage> {
  const image = makeImage(blockSize * 2, blockSize * 2);
  fillRect(image, 0, 0, blockSize, blockSize, RED);
  fillRect(image, blockSize, 0, blockSize, blockSize, GREEN);
  fillRect(image, 0, blockSize, blockSize, blockSize, BLUE);
  fillRect(image, blockSize, blockSize, blockSize, blockSize, WHITE);
  return image;
}

describe('pixelSnap pipeline', () => {
  it('runs detect -> snap -> alpha -> quantize -> outline -> scale in order', () => {
    const input = makeCenterBlock();
    const { image, info } = pixelSnapWithInfo(input, {
      colors: 4,
      outline: '#000000',
      scale: 2,
    });

    expect(info).toEqual({
      inputWidth: 12,
      inputHeight: 12,
      outputWidth: 6,
      outputHeight: 6,
      snappedWidth: 3,
      snappedHeight: 3,
      gridSize: 4,
      gridRequested: 'auto',
      gridDetected: true,
      mode: 'majority',
      scale: 2,
      colors: 2,
    });

    // Center red pixel upscaled 2x is at (2..3, 2..3).
    expect(getPixel(image, 2, 2)).toEqual(RED);
    expect(getPixel(image, 3, 3)).toEqual(RED);
    // 4-way outline neighbors upscaled 2x.
    expect(getPixel(image, 2, 1)).toEqual(BLACK);
    expect(getPixel(image, 1, 2)).toEqual(BLACK);
    expect(getPixel(image, 4, 2)).toEqual(BLACK);
    expect(getPixel(image, 2, 4)).toEqual(BLACK);
    expect(getPixel(image, 0, 0)).toEqual(CLEAR);
    expect(getPixel(image, 5, 5)).toEqual(CLEAR);

    // Input is never mutated.
    expect(getPixel(input, 6, 6)).toEqual(RED);
  });

  it('supports explicit grids with palette mapping', () => {
    const input = makeQuadrantImage(4);
    const { image, info } = pixelSnapWithInfo(input, { grid: 4, palette: 'pico8' });

    expect(info.gridSize).toBe(4);
    expect(info.gridRequested).toBe(4);
    expect(info.gridDetected).toBe(false);
    expect(info.outputWidth).toBe(2);
    expect(info.outputHeight).toBe(2);
    expect(info.colors).toBe(4);

    expect(getPixel(image, 0, 0)).toEqual([255, 0, 77, 255]);
    expect(getPixel(image, 1, 0)).toEqual([0, 228, 54, 255]);
    expect(getPixel(image, 0, 1)).toEqual([41, 173, 255, 255]);
    expect(getPixel(image, 1, 1)).toEqual([255, 241, 232, 255]);
  });

  it('applies the outline after quantization and supports expanded canvases', () => {
    const input = makeCenterBlock();
    const result = pixelSnap(input, {
      grid: 4,
      palette: 'pico8',
      outline: '#000000',
      outlineExpand: true,
    });

    expect(result.width).toBe(5);
    expect(result.height).toBe(5);
    expect(getPixel(result, 2, 2)).toEqual([255, 0, 77, 255]);
    expect(getPixel(result, 2, 1)).toEqual(BLACK);
    expect(getPixel(result, 1, 2)).toEqual(BLACK);
    expect(getPixel(result, 3, 2)).toEqual(BLACK);
    expect(getPixel(result, 2, 3)).toEqual(BLACK);
    expect(getPixel(result, 0, 0)).toEqual(CLEAR);
    expect(getPixel(result, 4, 4)).toEqual(CLEAR);
  });

  it('cleans semi-transparent halos before quantizing', () => {
    const input = makeImage(4, 4, [255, 0, 0, 90]);
    setPixel(input, 1, 1, [0, 0, 255, 200]);
    // Majority block is mostly alpha 90 (< 128) so the snapped pixel vanishes.
    const cleared = pixelSnap(input, { grid: 4 });
    expect(getPixel(cleared, 0, 0)).toEqual(CLEAR);

    const kept = pixelSnap(input, { grid: 4, alphaThreshold: 64 });
    expect(kept.width).toBe(1);
    expect(kept.height).toBe(1);
    expect(getPixel(kept, 0, 0)[3]).toBe(255);
  });

  it('validates pipeline options', () => {
    const input = makeQuadrantImage(4);
    expect(() => pixelSnap(input, { colors: 4, palette: 'pico8' })).toThrow(/not both/);
    expect(() => pixelSnap(input, { grid: 0 })).toThrow(RangeError);
    expect(() => pixelSnap(input, { grid: 1.5 })).toThrow(RangeError);
    expect(() => pixelSnap(input, { grid: 'bogus' as never })).toThrow(TypeError);
    expect(() => pixelSnap(input, { mode: 'nearest' as never })).toThrow(RangeError);
    expect(() => pixelSnap(input, { alphaThreshold: 300 })).toThrow(RangeError);
    expect(() => pixelSnap(input, { scale: 0 })).toThrow(RangeError);
    expect(() => pixelSnap(input, { metric: 'lab' as never })).toThrow(RangeError);
    expect(() => pixelSnap(input, { outline: '#12' })).toThrow(/Invalid hex color/);
    expect(() => pixelSnap(input, { outline: '#000000', outlineMode: 6 as never })).toThrow(
      RangeError,
    );
    expect(() => pixelSnap(null as never)).toThrow(TypeError);
  });
});
