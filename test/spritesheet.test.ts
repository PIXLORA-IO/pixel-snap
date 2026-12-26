import { describe, expect, it } from 'vitest';
import {
  METADATA_FORMATS,
  VERSION,
  buildMetadata,
  buildMetadataJson,
  isMetadataFormat,
  packSheet,
  sliceSheet,
} from '../src/index';
import type { PackFrameInput, SpriteSheetLayout } from '../src/index';
import {
  fillRect,
  getPixel,
  makeImage,
  setPixel,
  type RGBA,
} from './helpers';

const RED: RGBA = [255, 0, 0, 255];
const GREEN: RGBA = [0, 255, 0, 255];
const BLUE: RGBA = [0, 0, 255, 255];
const WHITE: RGBA = [255, 255, 255, 255];
const YELLOW: RGBA = [255, 255, 0, 255];
const CLEAR: RGBA = [0, 0, 0, 0];

/** 4x4 sheet laid out as a 2x2 grid of 2x2 frames, with one marker pixel. */
function makeQuadrantSheet() {
  const sheet = makeImage(4, 4);
  fillRect(sheet, 0, 0, 2, 2, RED);
  fillRect(sheet, 2, 0, 2, 2, GREEN);
  fillRect(sheet, 0, 2, 2, 2, BLUE);
  fillRect(sheet, 2, 2, 2, 2, WHITE);
  setPixel(sheet, 1, 0, YELLOW);
  return sheet;
}

describe('sliceSheet', () => {
  it('slices equal columns and rows in row-major order', () => {
    const sheet = makeQuadrantSheet();
    const sliced = sliceSheet(sheet, { columns: 2, rows: 2 });

    expect(sliced.width).toBe(4);
    expect(sliced.height).toBe(4);
    expect(sliced.columns).toBe(2);
    expect(sliced.rows).toBe(2);
    expect(sliced.frameWidth).toBe(2);
    expect(sliced.frameHeight).toBe(2);
    expect(sliced.frames).toHaveLength(4);

    expect(sliced.frames.map((frame) => frame.name)).toEqual([
      'frame_0',
      'frame_1',
      'frame_2',
      'frame_3',
    ]);
    expect(
      sliced.frames.map((frame) => [frame.index, frame.x, frame.y, frame.width, frame.height]),
    ).toEqual([
      [0, 0, 0, 2, 2],
      [1, 2, 0, 2, 2],
      [2, 0, 2, 2, 2],
      [3, 2, 2, 2, 2],
    ]);

    expect(getPixel(sliced.frames[0]!.image, 0, 1)).toEqual(RED);
    expect(getPixel(sliced.frames[0]!.image, 1, 0)).toEqual(YELLOW);
    expect(getPixel(sliced.frames[1]!.image, 0, 0)).toEqual(GREEN);
    expect(getPixel(sliced.frames[1]!.image, 1, 1)).toEqual(GREEN);
    expect(getPixel(sliced.frames[2]!.image, 1, 1)).toEqual(BLUE);
    expect(getPixel(sliced.frames[3]!.image, 0, 0)).toEqual(WHITE);
  });

  it('accepts a "<cols>x<rows>" string shorthand and prefixed names', () => {
    const sheet = makeQuadrantSheet();
    const shorthand = sliceSheet(sheet, '2x2');
    expect(shorthand.columns).toBe(2);
    expect(shorthand.rows).toBe(2);
    expect(shorthand.frames.map((frame) => frame.name)).toEqual([
      'frame_0',
      'frame_1',
      'frame_2',
      'frame_3',
    ]);
    expect(sliceSheet(sheet, '2X2').frames).toHaveLength(4);
    expect(sliceSheet(sheet, ' 2 x 2 ').frames).toHaveLength(4);

    const prefixed = sliceSheet(sheet, { columns: 2, rows: 2, namePrefix: '  hero  ' });
    expect(prefixed.frames.map((frame) => frame.name)).toEqual([
      'hero_0',
      'hero_1',
      'hero_2',
      'hero_3',
    ]);
  });

  it('zero-pads frame names when a sheet has ten or more frames', () => {
    const sheet = makeImage(4, 3, RED);
    const sliced = sliceSheet(sheet, { columns: 4, rows: 3 });
    expect(sliced.frames).toHaveLength(12);
    expect(sliced.frames[0]!.name).toBe('frame_00');
    expect(sliced.frames[9]!.name).toBe('frame_09');
    expect(sliced.frames[10]!.name).toBe('frame_10');
    expect(sliced.frames[11]!.name).toBe('frame_11');
    expect(sliced.frames[11]!.x).toBe(3);
    expect(sliced.frames[11]!.y).toBe(2);

    const nine = sliceSheet(makeImage(3, 3, RED), { columns: 3, rows: 3 });
    expect(nine.frames[0]!.name).toBe('frame_0');
    expect(nine.frames[8]!.name).toBe('frame_8');
  });

  it('slices fixed-size tiles with tileWidth and tileHeight', () => {
    const sheet = makeImage(6, 4);
    fillRect(sheet, 0, 0, 3, 2, RED);
    fillRect(sheet, 3, 0, 3, 2, GREEN);
    fillRect(sheet, 0, 2, 3, 2, BLUE);
    fillRect(sheet, 3, 2, 3, 2, WHITE);

    const sliced = sliceSheet(sheet, { tileWidth: 3, tileHeight: 2, namePrefix: 'tile' });
    expect(sliced.width).toBe(6);
    expect(sliced.height).toBe(4);
    expect(sliced.columns).toBe(2);
    expect(sliced.rows).toBe(2);
    expect(sliced.frameWidth).toBe(3);
    expect(sliced.frameHeight).toBe(2);
    expect(sliced.frames.map((frame) => frame.name)).toEqual([
      'tile_0',
      'tile_1',
      'tile_2',
      'tile_3',
    ]);
    expect(sliced.frames.map((frame) => [frame.x, frame.y])).toEqual([
      [0, 0],
      [3, 0],
      [0, 2],
      [3, 2],
    ]);
    expect(getPixel(sliced.frames[0]!.image, 0, 0)).toEqual(RED);
    expect(getPixel(sliced.frames[1]!.image, 0, 0)).toEqual(GREEN);
    expect(getPixel(sliced.frames[2]!.image, 2, 1)).toEqual(BLUE);
    expect(getPixel(sliced.frames[3]!.image, 2, 1)).toEqual(WHITE);

    const strip = sliceSheet(makeImage(6, 4, RED), { tileWidth: 2, tileHeight: 4 });
    expect(strip.columns).toBe(3);
    expect(strip.rows).toBe(1);
    expect(strip.frameWidth).toBe(2);
    expect(strip.frameHeight).toBe(4);
    expect(strip.frames).toHaveLength(3);
  });

  it('supports margin and spacing for padded sheets', () => {
    // 8x8 sheet: 2x2 frames at (1,1), (5,1), (1,5), (5,5) with 1px margin and 2px gaps.
    const sheet = makeImage(8, 8);
    fillRect(sheet, 1, 1, 2, 2, RED);
    fillRect(sheet, 5, 1, 2, 2, GREEN);
    fillRect(sheet, 1, 5, 2, 2, BLUE);
    fillRect(sheet, 5, 5, 2, 2, WHITE);

    const byGrid = sliceSheet(sheet, { columns: 2, rows: 2, margin: 1, spacing: 2 });
    expect(byGrid.width).toBe(8);
    expect(byGrid.height).toBe(8);
    expect(byGrid.columns).toBe(2);
    expect(byGrid.rows).toBe(2);
    expect(byGrid.frameWidth).toBe(2);
    expect(byGrid.frameHeight).toBe(2);
    expect(byGrid.frames.map((frame) => [frame.x, frame.y])).toEqual([
      [1, 1],
      [5, 1],
      [1, 5],
      [5, 5],
    ]);
    expect(getPixel(byGrid.frames[0]!.image, 0, 0)).toEqual(RED);
    expect(getPixel(byGrid.frames[1]!.image, 1, 1)).toEqual(GREEN);
    expect(getPixel(byGrid.frames[2]!.image, 0, 1)).toEqual(BLUE);
    expect(getPixel(byGrid.frames[3]!.image, 1, 0)).toEqual(WHITE);

    const byTiles = sliceSheet(sheet, {
      tileWidth: 2,
      tileHeight: 2,
      margin: 1,
      spacing: 2,
    });
    expect(byTiles.columns).toBe(2);
    expect(byTiles.rows).toBe(2);
    expect(byTiles.frameWidth).toBe(2);
    expect(byTiles.frameHeight).toBe(2);
    expect(byTiles.frames.map((frame) => [frame.x, frame.y])).toEqual([
      [1, 1],
      [5, 1],
      [1, 5],
      [5, 5],
    ]);
    expect(getPixel(byTiles.frames[3]!.image, 1, 1)).toEqual(WHITE);
  });

  it('attaches duration to sliced frames when provided', () => {
    const sheet = makeQuadrantSheet();
    const plain = sliceSheet(sheet, '2x2');
    expect(plain.frames[0]!.duration).toBeUndefined();
    expect(plain.frames[0]).not.toHaveProperty('duration');

    const timed = sliceSheet(sheet, { columns: 2, rows: 2, margin: 0, spacing: 0, duration: 80 });
    expect(timed.frames).toHaveLength(4);
    expect(timed.frames.map((frame) => frame.duration)).toEqual([80, 80, 80, 80]);
  });

  it('validates margin, spacing, and duration options', () => {
    const sheet = makeImage(8, 8, RED);
    expect(() => sliceSheet(sheet, { columns: 2, rows: 2, margin: 4 })).toThrow(
      /Margin 4 leaves no content area/,
    );
    expect(() => sliceSheet(sheet, { columns: 2, rows: 2, margin: 1, spacing: 1 })).toThrow(
      /with margin 1 and spacing 1 are not evenly divisible/,
    );
    expect(() => sliceSheet(sheet, { columns: 2, rows: 2, spacing: 10 })).toThrow(
      /not evenly divisible/,
    );
    expect(() => sliceSheet(sheet, { tileWidth: 7, tileHeight: 7, margin: 1 })).toThrow(
      /larger than the usable sheet area .*after 1px margin/,
    );
    expect(() => sliceSheet(sheet, { tileWidth: 4, tileHeight: 4, margin: 1 })).toThrow(
      /with margin 1 and spacing 0/,
    );
    expect(() => sliceSheet(sheet, { columns: 2, rows: 2, margin: -1 })).toThrow(RangeError);
    expect(() => sliceSheet(sheet, { columns: 2, rows: 2, margin: 1.5 })).toThrow(RangeError);
    expect(() => sliceSheet(sheet, { columns: 2, rows: 2, spacing: -1 })).toThrow(RangeError);
    expect(() => sliceSheet(sheet, { columns: 2, rows: 2, duration: 0 })).toThrow(
      /duration must be a positive number/,
    );
    expect(() => sliceSheet(sheet, { columns: 2, rows: 2, duration: -5 })).toThrow(RangeError);
    expect(() => sliceSheet(sheet, { columns: 2, rows: 2, duration: Number.NaN })).toThrow(
      RangeError,
    );
    expect(() =>
      sliceSheet(sheet, { columns: 2, rows: 2, duration: 'fast' as never }),
    ).toThrow(RangeError);
  });

  it('returns independent frame buffers', () => {
    const sheet = makeQuadrantSheet();
    const sliced = sliceSheet(sheet, { columns: 2, rows: 2 });
    expect(sliced.frames[0]!.image.data).not.toBe(sheet.data);
    setPixel(sliced.frames[0]!.image, 0, 0, GREEN);
    expect(getPixel(sliceSheet(sheet, '2x2').frames[0]!.image, 0, 0)).toEqual(RED);
    expect(getPixel(sheet, 0, 0)).toEqual(RED);
    expect(getPixel(sliced.frames[1]!.image, 0, 0)).toEqual(GREEN);
  });

  it('validates options and sheet geometry', () => {
    const sheet = makeImage(4, 4, RED);
    expect(() =>
      sliceSheet(sheet, { columns: 2, rows: 2, tileWidth: 2, tileHeight: 2 }),
    ).toThrow(/not both/);
    expect(() => sliceSheet(sheet, {})).toThrow(/Specify columns and rows/);
    expect(() => sliceSheet(sheet, { columns: 2 })).toThrow(/Both columns and rows/);
    expect(() => sliceSheet(sheet, { rows: 2 })).toThrow(/Both columns and rows/);
    expect(() => sliceSheet(sheet, { tileWidth: 2 })).toThrow(/Both tileWidth and tileHeight/);
    expect(() => sliceSheet(sheet, { tileHeight: 2 })).toThrow(/Both tileWidth and tileHeight/);
    expect(() => sliceSheet(sheet, { columns: 3, rows: 2 })).toThrow(/not evenly divisible/);
    expect(() => sliceSheet(makeImage(5, 5, RED), { tileWidth: 2, tileHeight: 2 })).toThrow(
      /not evenly divisible/,
    );
    expect(() => sliceSheet(sheet, { tileWidth: 5, tileHeight: 5 })).toThrow(
      /larger than the sheet/,
    );
    expect(() => sliceSheet(sheet, { columns: 0, rows: 2 })).toThrow(RangeError);
    expect(() => sliceSheet(sheet, { columns: 2, rows: 2, namePrefix: '   ' })).toThrow(RangeError);
    expect(() => sliceSheet(sheet, 'nonsense')).toThrow(/Invalid grid specification/);
    expect(() => sliceSheet(sheet, '2x')).toThrow(/Invalid grid specification/);
    expect(() => sliceSheet(sheet, '0x2')).toThrow(RangeError);
    expect(() => sliceSheet(sheet, null as never)).toThrow(TypeError);
  });
});

describe('packSheet', () => {
  it('packs raw frames into a grid with default columns and rects', () => {
    const packed = packSheet([
      makeImage(2, 2, RED),
      makeImage(2, 2, GREEN),
      makeImage(2, 2, BLUE),
    ]);

    expect(packed.width).toBe(4);
    expect(packed.height).toBe(4);
    expect(packed.columns).toBe(2);
    expect(packed.rows).toBe(2);
    expect(packed.cellWidth).toBe(2);
    expect(packed.cellHeight).toBe(2);
    expect(packed.imageName).toBe('sheet.png');
    expect(packed.frames).toEqual([
      { name: 'frame_0', x: 0, y: 0, width: 2, height: 2 },
      { name: 'frame_1', x: 2, y: 0, width: 2, height: 2 },
      { name: 'frame_2', x: 0, y: 2, width: 2, height: 2 },
    ]);
    expect(getPixel(packed.image, 0, 0)).toEqual(RED);
    expect(getPixel(packed.image, 3, 1)).toEqual(GREEN);
    expect(getPixel(packed.image, 0, 3)).toEqual(BLUE);
    expect(getPixel(packed.image, 2, 2)).toEqual(CLEAR);
  });

  it('defaults to ceil(sqrt(frameCount)) columns', () => {
    const expectations: Array<[number, number, number]> = [
      [1, 1, 1],
      [2, 2, 1],
      [3, 2, 2],
      [4, 2, 2],
      [5, 3, 2],
      [9, 3, 3],
    ];
    for (const [count, columns, rows] of expectations) {
      const frames = Array.from({ length: count }, () => makeImage(1, 1, RED));
      const packed = packSheet(frames);
      expect(packed.columns, `count ${count}`).toBe(columns);
      expect(packed.rows, `count ${count}`).toBe(rows);
      expect(packed.frames, `count ${count}`).toHaveLength(count);
      expect(packed.width).toBe(columns);
      expect(packed.height).toBe(rows);
    }
  });

  it('supports explicit columns, padding, and variable frame sizes', () => {
    const small = makeImage(2, 2, RED);
    const wide = makeImage(4, 1, GREEN);
    const tall = makeImage(1, 3, BLUE);
    const packed = packSheet([small, wide, tall], { columns: 2, padding: 1 });

    expect(packed.cellWidth).toBe(4);
    expect(packed.cellHeight).toBe(3);
    expect(packed.columns).toBe(2);
    expect(packed.rows).toBe(2);
    expect(packed.width).toBe(9);
    expect(packed.height).toBe(7);
    expect(packed.frames).toEqual([
      { name: 'frame_0', x: 0, y: 0, width: 2, height: 2 },
      { name: 'frame_1', x: 5, y: 0, width: 4, height: 1 },
      { name: 'frame_2', x: 0, y: 4, width: 1, height: 3 },
    ]);
    expect(getPixel(packed.image, 0, 0)).toEqual(RED);
    expect(getPixel(packed.image, 5, 0)).toEqual(GREEN);
    expect(getPixel(packed.image, 0, 4)).toEqual(BLUE);
    expect(getPixel(packed.image, 2, 0)).toEqual(CLEAR);
    expect(getPixel(packed.image, 4, 0)).toEqual(CLEAR);
    expect(getPixel(packed.image, 5, 1)).toEqual(CLEAR);
    expect(getPixel(packed.image, 0, 3)).toEqual(CLEAR);
  });

  it('preserves names and durations and disambiguates duplicates', () => {
    const frames: PackFrameInput[] = [
      { image: makeImage(1, 1, RED), name: ' idle ', duration: 120 },
      { image: makeImage(1, 1, GREEN), name: 'walk', duration: 80 },
      { image: makeImage(1, 1, BLUE), name: 'idle' },
      { image: makeImage(1, 1, WHITE), name: 'idle' },
    ];
    const packed = packSheet(frames, { columns: 4 });
    expect(packed.frames).toEqual([
      { name: 'idle', x: 0, y: 0, width: 1, height: 1, duration: 120 },
      { name: 'walk', x: 1, y: 0, width: 1, height: 1, duration: 80 },
      { name: 'idle_2', x: 2, y: 0, width: 1, height: 1 },
      { name: 'idle_3', x: 3, y: 0, width: 1, height: 1 },
    ]);

    const tricky = packSheet([
      { image: makeImage(1, 1, RED), name: 'hero' },
      { image: makeImage(1, 1, RED), name: 'hero_2' },
      { image: makeImage(1, 1, RED), name: 'hero' },
    ]);
    expect(tricky.frames.map((frame) => frame.name)).toEqual(['hero', 'hero_2', 'hero_3']);

    const prefixed = packSheet([makeImage(1, 1, RED), makeImage(1, 1, RED)], {
      namePrefix: 'run',
      imageName: 'hero.png',
    });
    expect(prefixed.imageName).toBe('hero.png');
    expect(prefixed.frames.map((frame) => frame.name)).toEqual(['run_0', 'run_1']);
  });

  it('round-trips a sliced sheet back into the original image', () => {
    const sheet = makeQuadrantSheet();
    const sliced = sliceSheet(sheet, { columns: 2, rows: 2 });
    const repacked = packSheet(sliced.frames, { columns: 2 });

    expect(repacked.width).toBe(4);
    expect(repacked.height).toBe(4);
    expect(repacked.columns).toBe(2);
    expect(repacked.rows).toBe(2);
    expect(repacked.frames.map((frame) => frame.name)).toEqual(
      sliced.frames.map((frame) => frame.name),
    );
    expect(repacked.frames.map((frame) => [frame.x, frame.y, frame.width, frame.height])).toEqual(
      sliced.frames.map((frame) => [frame.x, frame.y, frame.width, frame.height]),
    );
    expect(Array.from(repacked.image.data)).toEqual(Array.from(sheet.data));
  });

  it('validates frames and options', () => {
    const frame = makeImage(1, 1, RED);
    expect(() => packSheet([])).toThrow(/at least one frame/);
    expect(() => packSheet(null as never)).toThrow(/at least one frame/);
    expect(() => packSheet([frame], { columns: 0 })).toThrow(RangeError);
    expect(() => packSheet([frame], { columns: 1.5 })).toThrow(RangeError);
    expect(() => packSheet([frame, frame], { columns: 3 })).toThrow(
      /cannot exceed the number of frames/,
    );
    expect(() => packSheet([frame], { padding: -1 })).toThrow(RangeError);
    expect(() => packSheet([frame], { padding: 1.5 })).toThrow(RangeError);
    expect(() => packSheet([frame], { namePrefix: '' })).toThrow(RangeError);
    expect(() => packSheet([frame], { imageName: '   ' })).toThrow(RangeError);
    expect(() => packSheet([{ image: frame, name: '  ' }])).toThrow(RangeError);
    expect(() => packSheet([{ image: frame, duration: 0 }])).toThrow(RangeError);
    expect(() => packSheet([{ image: frame, duration: -5 }])).toThrow(RangeError);
    expect(() => packSheet([{ image: frame, duration: Number.NaN }])).toThrow(RangeError);
    expect(() => packSheet([{ image: frame, duration: Number.POSITIVE_INFINITY }])).toThrow(
      RangeError,
    );
    expect(() =>
      packSheet([
        { image: { width: 0, height: 1, data: new Uint8ClampedArray(0) } as never },
      ]),
    ).toThrow(RangeError);
  });
});

describe('sprite sheet metadata', () => {
  function sampleLayout(): SpriteSheetLayout {
    return {
      width: 16,
      height: 8,
      imageName: 'hero.png',
      frames: [
        { name: 'idle_0', x: 0, y: 0, width: 8, height: 8, duration: 120 },
        { name: 'idle_1', x: 8, y: 0, width: 8, height: 8 },
      ],
    };
  }

  it('exposes and validates supported metadata formats', () => {
    expect(METADATA_FORMATS).toEqual(['phaser', 'godot', 'aseprite', 'unity']);
    for (const format of METADATA_FORMATS) {
      expect(isMetadataFormat(format)).toBe(true);
    }
    expect(isMetadataFormat('Phaser')).toBe(false);
    expect(isMetadataFormat('xml')).toBe(false);
    expect(() => buildMetadata('xml' as never, sampleLayout())).toThrow(
      /Unsupported metadata format "xml"/,
    );
  });

  it('builds Phaser 3 JSON Hash metadata', () => {
    expect(buildMetadata('phaser', sampleLayout())).toEqual({
      frames: {
        idle_0: {
          frame: { x: 0, y: 0, w: 8, h: 8 },
          rotated: false,
          trimmed: false,
          spriteSourceSize: { x: 0, y: 0, w: 8, h: 8 },
          sourceSize: { w: 8, h: 8 },
        },
        idle_1: {
          frame: { x: 8, y: 0, w: 8, h: 8 },
          rotated: false,
          trimmed: false,
          spriteSourceSize: { x: 0, y: 0, w: 8, h: 8 },
          sourceSize: { w: 8, h: 8 },
        },
      },
      meta: {
        app: 'pixel-snap',
        version: VERSION,
        image: 'hero.png',
        format: 'RGBA8888',
        size: { w: 16, h: 8 },
        scale: 1,
      },
    });
  });

  it('builds Aseprite JSON Hash metadata with durations and frame tags', () => {
    expect(buildMetadata('aseprite', sampleLayout())).toEqual({
      frames: {
        idle_0: {
          frame: { x: 0, y: 0, w: 8, h: 8 },
          rotated: false,
          trimmed: false,
          spriteSourceSize: { x: 0, y: 0, w: 8, h: 8 },
          sourceSize: { w: 8, h: 8 },
          duration: 120,
        },
        idle_1: {
          frame: { x: 8, y: 0, w: 8, h: 8 },
          rotated: false,
          trimmed: false,
          spriteSourceSize: { x: 0, y: 0, w: 8, h: 8 },
          sourceSize: { w: 8, h: 8 },
          duration: 100,
        },
      },
      meta: {
        app: 'pixel-snap',
        version: VERSION,
        image: 'hero.png',
        format: 'RGBA8888',
        size: { w: 16, h: 8 },
        scale: '1',
        frameTags: [{ name: 'animation', from: 0, to: 1, direction: 'forward' }],
      },
    });

    const rounded = buildMetadata('aseprite', {
      width: 4,
      height: 4,
      frames: [
        { name: 'fast', x: 0, y: 0, width: 2, height: 2, duration: 41.666666666666664 },
        { name: 'tiny', x: 2, y: 2, width: 2, height: 2, duration: 0.2 },
      ],
    }) as { frames: Record<string, { duration: number }>; meta: Record<string, unknown> };
    expect(rounded.frames.fast!.duration).toBe(42);
    expect(rounded.frames.tiny!.duration).toBe(1);
    expect(rounded.meta.image).toBe('sheet.png');
  });

  it('builds Unity atlas metadata with filenames and pivots', () => {
    expect(buildMetadata('unity', sampleLayout())).toEqual({
      frames: {
        idle_0: {
          filename: 'idle_0',
          frame: { x: 0, y: 0, w: 8, h: 8 },
          rotated: false,
          trimmed: false,
          spriteSourceSize: { x: 0, y: 0, w: 8, h: 8 },
          sourceSize: { w: 8, h: 8 },
          pivot: { x: 0.5, y: 0.5 },
        },
        idle_1: {
          filename: 'idle_1',
          frame: { x: 8, y: 0, w: 8, h: 8 },
          rotated: false,
          trimmed: false,
          spriteSourceSize: { x: 0, y: 0, w: 8, h: 8 },
          sourceSize: { w: 8, h: 8 },
          pivot: { x: 0.5, y: 0.5 },
        },
      },
      meta: {
        app: 'pixel-snap',
        version: VERSION,
        image: 'hero.png',
        format: 'RGBA8888',
        size: { w: 16, h: 8 },
        scale: 1,
      },
    });
  });

  it('builds Godot-oriented JSON metadata with regions and animations', () => {
    expect(buildMetadata('godot', sampleLayout())).toEqual({
      texture: 'hero.png',
      format: 'RGBA8888',
      size: { width: 16, height: 8 },
      frames: [
        {
          index: 0,
          name: 'idle_0',
          region: { x: 0, y: 0, width: 8, height: 8 },
          duration: 0.12,
        },
        {
          index: 1,
          name: 'idle_1',
          region: { x: 8, y: 0, width: 8, height: 8 },
          duration: 0.1,
        },
      ],
      animations: [{ name: 'default', frames: [0, 1], loop: true }],
      meta: { app: 'pixel-snap', version: VERSION },
    });
  });

  it('serializes metadata as pretty or compact JSON with a trailing newline', () => {
    const layout = sampleLayout();
    const pretty = buildMetadataJson('phaser', layout);
    expect(pretty.endsWith('\n')).toBe(true);
    expect(pretty).toContain('\n  "frames": {');
    expect(JSON.parse(pretty)).toEqual(buildMetadata('phaser', layout));

    const compact = buildMetadataJson('phaser', layout, false);
    expect(compact.endsWith('\n')).toBe(true);
    expect(compact.trim().includes('\n')).toBe(false);
    expect(JSON.parse(compact)).toEqual(buildMetadata('phaser', layout));
  });

  it('validates sprite sheet layouts', () => {
    const base: SpriteSheetLayout = {
      width: 8,
      height: 8,
      frames: [{ name: 'a', x: 0, y: 0, width: 8, height: 8 }],
    };

    expect(() => buildMetadata('phaser', null as never)).toThrow(TypeError);

    for (const format of METADATA_FORMATS) {
      expect(() => buildMetadata(format, { ...base, width: 0 })).toThrow(RangeError);
      expect(() => buildMetadata(format, { ...base, defaultDuration: 0 })).toThrow(RangeError);
      expect(() => buildMetadata(format, { ...base, imageName: '  ' })).toThrow(RangeError);
      expect(() => buildMetadata(format, { ...base, frames: [] })).toThrow(/at least one frame/);
      expect(() =>
        buildMetadata(format, {
          ...base,
          frames: [
            { name: 'a', x: 0, y: 0, width: 8, height: 8 },
            { name: 'a', x: 0, y: 0, width: 4, height: 4 },
          ],
        }),
      ).toThrow(/Duplicate frame name "a"/);
      expect(() =>
        buildMetadata(format, {
          ...base,
          frames: [{ name: 'a', x: 4, y: 0, width: 8, height: 8 }],
        }),
      ).toThrow(/lies outside the 8x8 sheet/);
      expect(() =>
        buildMetadata(format, {
          ...base,
          frames: [{ name: 'a', x: -1, y: 0, width: 8, height: 8 }],
        }),
      ).toThrow(RangeError);
      expect(() =>
        buildMetadata(format, {
          ...base,
          frames: [{ name: 'a', x: 0, y: 0, width: 0, height: 8 }],
        }),
      ).toThrow(RangeError);
      expect(() =>
        buildMetadata(format, {
          ...base,
          frames: [{ name: 'a', x: 0, y: 0, width: 8, height: 8, duration: 0 }],
        }),
      ).toThrow(RangeError);
      expect(() =>
        buildMetadata(format, {
          ...base,
          frames: [{ name: '  ', x: 0, y: 0, width: 8, height: 8 }],
        }),
      ).toThrow(RangeError);
    }
  });
});
