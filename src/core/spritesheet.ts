import type {
  MetadataFormat,
  PackedSheet,
  PackFrameInput,
  PackOptions,
  PixelGrid,
  SliceOptions,
  SlicedSheet,
  SpriteFrame,
  SpriteFrameRect,
  SpriteMetadata,
  SpriteSheetLayout,
} from '../types';
import { VERSION } from '../version';
import { assertInteger, assertPixelGrid, createGrid } from './utils';

export const METADATA_FORMATS: readonly MetadataFormat[] = Object.freeze([
  'phaser',
  'godot',
  'aseprite',
  'unity',
]);

export function isMetadataFormat(value: string): value is MetadataFormat {
  return (METADATA_FORMATS as readonly string[]).includes(value);
}

function normalizePrefix(prefix: string | undefined, fallback = 'frame'): string {
  if (prefix === undefined) return fallback;
  if (typeof prefix !== 'string' || prefix.trim().length === 0) {
    throw new RangeError('namePrefix must be a non-empty string.');
  }
  return prefix.trim();
}

function makeFrameName(prefix: string, index: number, total: number): string {
  const width = Math.max(1, String(Math.max(0, total - 1)).length);
  return `${prefix}_${String(index).padStart(width, '0')}`;
}

function parseGridSpec(spec: string): { columns: number; rows: number } {
  if (typeof spec !== 'string') {
    throw new TypeError('Grid specification must be a string such as "4x4".');
  }
  const match = /^\s*(\d+)\s*[xX×]\s*(\d+)\s*$/.exec(spec);
  if (!match) {
    throw new Error(`Invalid grid specification "${spec}". Expected "<columns>x<rows>", e.g. 4x4.`);
  }
  return {
    columns: assertInteger(Number.parseInt(match[1] ?? '', 10), 'columns', 1),
    rows: assertInteger(Number.parseInt(match[2] ?? '', 10), 'rows', 1),
  };
}

function cropGrid(image: PixelGrid, x: number, y: number, width: number, height: number): PixelGrid {
  const output = createGrid(width, height);
  const rowBytes = width * 4;
  for (let row = 0; row < height; row += 1) {
    const srcStart = ((y + row) * image.width + x) * 4;
    output.data.set(image.data.subarray(srcStart, srcStart + rowBytes), row * rowBytes);
  }
  return output;
}

function blitGrid(destination: PixelGrid, source: PixelGrid, x: number, y: number): void {
  const rowBytes = source.width * 4;
  for (let row = 0; row < source.height; row += 1) {
    const srcStart = row * rowBytes;
    const dstStart = ((y + row) * destination.width + x) * 4;
    destination.data.set(source.data.subarray(srcStart, srcStart + rowBytes), dstStart);
  }
}

/**
 * Slices a uniform sprite sheet into individual frames.
 *
 * Specify either columns + rows (equal grid cells) or tileWidth + tileHeight
 * (fixed-size tiles). Optional margin skips an outer border and spacing skips
 * transparent gutters between cells (for sheets exported with padding or
 * spacing). The usable area must divide evenly; partial tiles are rejected
 * rather than silently cropped. A string like "4x4" is shorthand for
 * columns x rows. Optional duration is attached to every sliced frame.
 */
export function sliceSheet(image: PixelGrid, options: SliceOptions | string): SlicedSheet {
  assertPixelGrid(image);

  const opts: SliceOptions =
    typeof options === 'string'
      ? parseGridSpec(options)
      : options && typeof options === 'object'
        ? options
        : (() => {
            throw new TypeError('sliceSheet options must be an object or a "<cols>x<rows>" string.');
          })();

  const hasGrid = opts.columns !== undefined || opts.rows !== undefined;
  const hasTile = opts.tileWidth !== undefined || opts.tileHeight !== undefined;

  if (hasGrid && hasTile) {
    throw new Error('Specify either columns/rows or tileWidth/tileHeight, not both.');
  }
  if (!hasGrid && !hasTile) {
    throw new Error('Specify columns and rows, or tileWidth and tileHeight.');
  }

  const margin = assertInteger(opts.margin ?? 0, 'margin', 0);
  const spacing = assertInteger(opts.spacing ?? 0, 'spacing', 0);
  const duration = opts.duration;
  if (
    duration !== undefined &&
    (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0)
  ) {
    throw new RangeError('duration must be a positive number of milliseconds when provided.');
  }

  const usableWidth = image.width - margin * 2;
  const usableHeight = image.height - margin * 2;
  if (usableWidth <= 0 || usableHeight <= 0) {
    throw new RangeError(
      `Margin ${margin} leaves no content area inside the ${image.width}x${image.height} sheet.`,
    );
  }
  const decorator = margin > 0 || spacing > 0 ? ` with margin ${margin} and spacing ${spacing}` : '';

  let columns: number;
  let rows: number;
  let frameWidth: number;
  let frameHeight: number;

  if (hasGrid) {
    if (opts.columns === undefined || opts.rows === undefined) {
      throw new Error('Both columns and rows must be specified together.');
    }
    columns = assertInteger(opts.columns, 'columns', 1);
    rows = assertInteger(opts.rows, 'rows', 1);
    const contentWidth = usableWidth - spacing * (columns - 1);
    const contentHeight = usableHeight - spacing * (rows - 1);
    if (
      contentWidth <= 0 ||
      contentHeight <= 0 ||
      contentWidth % columns !== 0 ||
      contentHeight % rows !== 0
    ) {
      throw new RangeError(
        `Sheet dimensions ${image.width}x${image.height}${decorator} are not evenly divisible by a ${columns}x${rows} grid.`,
      );
    }
    frameWidth = contentWidth / columns;
    frameHeight = contentHeight / rows;
  } else {
    if (opts.tileWidth === undefined || opts.tileHeight === undefined) {
      throw new Error('Both tileWidth and tileHeight must be specified together.');
    }
    const tileWidth = assertInteger(opts.tileWidth, 'tileWidth', 1);
    const tileHeight = assertInteger(opts.tileHeight, 'tileHeight', 1);
    if (tileWidth > usableWidth || tileHeight > usableHeight) {
      if (margin === 0 && spacing === 0) {
        throw new RangeError(
          `Tile size ${tileWidth}x${tileHeight} is larger than the sheet (${image.width}x${image.height}).`,
        );
      }
      const areaNote = margin > 0 ? ` after ${margin}px margin` : '';
      throw new RangeError(
        `Tile size ${tileWidth}x${tileHeight} is larger than the usable sheet area (${usableWidth}x${usableHeight}${areaNote}).`,
      );
    }
    const stepX = tileWidth + spacing;
    const stepY = tileHeight + spacing;
    if ((usableWidth + spacing) % stepX !== 0 || (usableHeight + spacing) % stepY !== 0) {
      throw new RangeError(
        `Sheet dimensions ${image.width}x${image.height}${decorator} are not evenly divisible by tile size ${tileWidth}x${tileHeight}.`,
      );
    }
    frameWidth = tileWidth;
    frameHeight = tileHeight;
    columns = (usableWidth + spacing) / stepX;
    rows = (usableHeight + spacing) / stepY;
  }

  const prefix = normalizePrefix(opts.namePrefix);
  const total = columns * rows;
  const frames: SpriteFrame[] = [];

  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const index = row * columns + column;
      const x = margin + column * (frameWidth + spacing);
      const y = margin + row * (frameHeight + spacing);
      const frame: SpriteFrame = {
        name: makeFrameName(prefix, index, total),
        index,
        x,
        y,
        width: frameWidth,
        height: frameHeight,
        image: cropGrid(image, x, y, frameWidth, frameHeight),
      };
      if (duration !== undefined) frame.duration = duration;
      frames.push(frame);
    }
  }

  return {
    width: image.width,
    height: image.height,
    columns,
    rows,
    frameWidth,
    frameHeight,
    frames,
  };
}

function isPackFrameInput(value: PixelGrid | PackFrameInput): value is PackFrameInput {
  return typeof value === 'object' && value !== null && 'image' in value;
}

/**
 * Packs frames into a clean uniform grid sheet.
 *
 * Cells are sized to the largest frame and frames are top-left aligned inside
 * their cell. Optional padding adds transparent spacing between cells. Frame
 * names are preserved (auto-generated as prefix_0, prefix_1, ... when absent)
 * and duplicate names are disambiguated with _2, _3, ... suffixes.
 */
export function packSheet(
  frames: ReadonlyArray<PixelGrid | PackFrameInput>,
  options: PackOptions = {},
): PackedSheet {
  if (!Array.isArray(frames) || frames.length === 0) {
    throw new Error('packSheet requires at least one frame.');
  }

  const total = frames.length;
  const prefix = normalizePrefix(options.namePrefix);
  const padding = assertInteger(options.padding ?? 0, 'padding', 0);
  let columns = options.columns ?? Math.ceil(Math.sqrt(total));
  columns = assertInteger(columns, 'columns', 1);
  if (columns > total) {
    throw new RangeError(`columns (${columns}) cannot exceed the number of frames (${total}).`);
  }
  const rows = Math.ceil(total / columns);

  const imageName = options.imageName ?? 'sheet.png';
  if (typeof imageName !== 'string' || imageName.trim().length === 0) {
    throw new RangeError('imageName must be a non-empty string.');
  }

  const usedNames = new Set<string>();
  const normalizedFrames: Array<{ image: PixelGrid; name: string; duration?: number }> = [];

  for (let index = 0; index < frames.length; index += 1) {
    const entry = frames[index];
    let image: PixelGrid;
    let rawName: string | undefined;
    let duration: number | undefined;

    if (entry && isPackFrameInput(entry)) {
      image = entry.image;
      rawName = entry.name;
      duration = entry.duration;
    } else {
      image = entry as PixelGrid;
    }

    assertPixelGrid(image, `frames[${index}].image`);

    let name: string;
    if (rawName !== undefined) {
      if (typeof rawName !== 'string' || rawName.trim().length === 0) {
        throw new RangeError(`frames[${index}].name must be a non-empty string when provided.`);
      }
      name = rawName.trim();
    } else {
      name = makeFrameName(prefix, index, total);
    }

    if (usedNames.has(name)) {
      let suffix = 2;
      while (usedNames.has(`${name}_${suffix}`)) suffix += 1;
      name = `${name}_${suffix}`;
    }
    usedNames.add(name);

    if (duration !== undefined) {
      if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0) {
        throw new RangeError(
          `frames[${index}].duration must be a positive number of milliseconds when provided.`,
        );
      }
    }

    normalizedFrames.push({ image, name, duration });
  }

  let cellWidth = 0;
  let cellHeight = 0;
  for (const frame of normalizedFrames) {
    if (frame.image.width > cellWidth) cellWidth = frame.image.width;
    if (frame.image.height > cellHeight) cellHeight = frame.image.height;
  }

  const width = columns * cellWidth + (columns - 1) * padding;
  const height = rows * cellHeight + (rows - 1) * padding;
  const sheetImage = createGrid(width, height);
  const rects: SpriteFrameRect[] = [];

  for (let index = 0; index < normalizedFrames.length; index += 1) {
    const frame = normalizedFrames[index];
    if (!frame) continue;
    const column = index % columns;
    const row = Math.floor(index / columns);
    const x = column * (cellWidth + padding);
    const y = row * (cellHeight + padding);
    blitGrid(sheetImage, frame.image, x, y);

    const rect: SpriteFrameRect = {
      name: frame.name,
      x,
      y,
      width: frame.image.width,
      height: frame.image.height,
    };
    if (frame.duration !== undefined) rect.duration = frame.duration;
    rects.push(rect);
  }

  return {
    width,
    height,
    columns,
    rows,
    cellWidth,
    cellHeight,
    imageName,
    frames: rects,
    image: sheetImage,
  };
}

interface NormalizedFrame {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  durationMs: number;
}

function validateLayout(layout: SpriteSheetLayout): {
  width: number;
  height: number;
  imageName: string;
  frames: NormalizedFrame[];
  defaultDuration: number;
} {
  if (!layout || typeof layout !== 'object') {
    throw new TypeError('Sprite sheet layout must be an object.');
  }
  const width = assertInteger(layout.width, 'layout.width', 1);
  const height = assertInteger(layout.height, 'layout.height', 1);
  const imageName = layout.imageName ?? 'sheet.png';
  if (typeof imageName !== 'string' || imageName.trim().length === 0) {
    throw new RangeError('layout.imageName must be a non-empty string.');
  }
  const defaultDuration = layout.defaultDuration ?? 100;
  if (typeof defaultDuration !== 'number' || !Number.isFinite(defaultDuration) || defaultDuration <= 0) {
    throw new RangeError('layout.defaultDuration must be a positive number of milliseconds.');
  }
  if (!Array.isArray(layout.frames) || layout.frames.length === 0) {
    throw new Error('Sprite sheet layout requires at least one frame.');
  }

  const names = new Set<string>();
  const frames: NormalizedFrame[] = layout.frames.map((frame, index) => {
    if (!frame || typeof frame !== 'object') {
      throw new TypeError(`layout.frames[${index}] must be a frame rect object.`);
    }
    if (typeof frame.name !== 'string' || frame.name.trim().length === 0) {
      throw new RangeError(`layout.frames[${index}].name must be a non-empty string.`);
    }
    if (names.has(frame.name)) {
      throw new Error(`Duplicate frame name "${frame.name}" in sprite sheet layout.`);
    }
    names.add(frame.name);

    const x = assertInteger(frame.x, `layout.frames[${index}].x`, 0);
    const y = assertInteger(frame.y, `layout.frames[${index}].y`, 0);
    const frameWidth = assertInteger(frame.width, `layout.frames[${index}].width`, 1);
    const frameHeight = assertInteger(frame.height, `layout.frames[${index}].height`, 1);
    if (x + frameWidth > width || y + frameHeight > height) {
      throw new RangeError(
        `Frame "${frame.name}" (${x},${y} ${frameWidth}x${frameHeight}) lies outside the ${width}x${height} sheet.`,
      );
    }

    let durationMs = defaultDuration;
    if (frame.duration !== undefined) {
      if (typeof frame.duration !== 'number' || !Number.isFinite(frame.duration) || frame.duration <= 0) {
        throw new RangeError(`Frame "${frame.name}" duration must be a positive number of milliseconds.`);
      }
      durationMs = frame.duration;
    }

    return {
      name: frame.name,
      x,
      y,
      width: frameWidth,
      height: frameHeight,
      durationMs,
    };
  });

  return { width, height, imageName, frames, defaultDuration };
}

function atlasFrame(frame: NormalizedFrame): Record<string, unknown> {
  return {
    frame: { x: frame.x, y: frame.y, w: frame.width, h: frame.height },
    rotated: false,
    trimmed: false,
    spriteSourceSize: { x: 0, y: 0, w: frame.width, h: frame.height },
    sourceSize: { w: frame.width, h: frame.height },
  };
}

function baseMeta(width: number, height: number, imageName: string): Record<string, unknown> {
  return {
    app: 'pixel-snap',
    version: VERSION,
    image: imageName,
    format: 'RGBA8888',
    size: { w: width, h: height },
    scale: 1,
  };
}

/**
 * Builds sprite sheet metadata for game engines and tools.
 *
 * Supported formats:
 * - phaser: Phaser 3 JSON Hash atlas.
 * - aseprite: Aseprite JSON Hash atlas (with frame durations and a frame tag).
 * - unity: TexturePacker-style hash atlas with filename and pivot per frame.
 * - godot: Godot-oriented JSON atlas with AtlasTexture-style regions and a
 *   "default" animation listing frame indices.
 */
export function buildMetadata(format: MetadataFormat, layout: SpriteSheetLayout): SpriteMetadata {
  if (!isMetadataFormat(format)) {
    throw new RangeError(
      `Unsupported metadata format "${String(format)}". Expected one of: ${METADATA_FORMATS.join(', ')}.`,
    );
  }

  const { width, height, imageName, frames } = validateLayout(layout);

  if (format === 'phaser') {
    const entries: Array<[string, unknown]> = frames.map((frame) => [frame.name, atlasFrame(frame)]);
    return {
      frames: Object.fromEntries(entries),
      meta: baseMeta(width, height, imageName),
    };
  }

  if (format === 'aseprite') {
    const entries: Array<[string, unknown]> = frames.map((frame) => [
      frame.name,
      {
        ...atlasFrame(frame),
        duration: Math.max(1, Math.round(frame.durationMs)),
      },
    ]);
    return {
      frames: Object.fromEntries(entries),
      meta: {
        ...baseMeta(width, height, imageName),
        scale: '1',
        frameTags: [
          {
            name: 'animation',
            from: 0,
            to: frames.length - 1,
            direction: 'forward',
          },
        ],
      },
    };
  }

  if (format === 'unity') {
    const entries: Array<[string, unknown]> = frames.map((frame) => [
      frame.name,
      {
        filename: frame.name,
        ...atlasFrame(frame),
        pivot: { x: 0.5, y: 0.5 },
      },
    ]);
    return {
      frames: Object.fromEntries(entries),
      meta: baseMeta(width, height, imageName),
    };
  }

  // Godot-oriented JSON atlas.
  return {
    texture: imageName,
    format: 'RGBA8888',
    size: { width, height },
    frames: frames.map((frame, index) => ({
      index,
      name: frame.name,
      region: { x: frame.x, y: frame.y, width: frame.width, height: frame.height },
      duration: Number((frame.durationMs / 1000).toFixed(6)),
    })),
    animations: [
      {
        name: 'default',
        frames: frames.map((_, index) => index),
        loop: true,
      },
    ],
    meta: {
      app: 'pixel-snap',
      version: VERSION,
    },
  };
}

/** Serializes buildMetadata output as JSON (pretty-printed by default). */
export function buildMetadataJson(
  format: MetadataFormat,
  layout: SpriteSheetLayout,
  pretty = true,
): string {
  return `${JSON.stringify(buildMetadata(format, layout), null, pretty ? 2 : 0)}\n`;
}
