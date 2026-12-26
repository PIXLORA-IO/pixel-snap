#!/usr/bin/env node
import { Command, CommanderError } from 'commander';
import { existsSync, readdirSync, realpathSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import type { Dirent } from 'node:fs';
import path from 'node:path';
import {
  METADATA_FORMATS,
  buildMetadataJson,
  getBuiltinPalette,
  isMetadataFormat,
  loadPalette,
  packSheet,
  parseHexColor,
  pixelSnapWithInfo,
  readPngFile,
  sliceSheet,
  writePngFile,
} from './index';
import type {
  DistanceMetric,
  MetadataFormat,
  OutlineMode,
  PackFrameInput,
  PixelSnapOptions,
  Palette,
  SliceOptions,
  SnapMode,
  SpriteFrameRect,
} from './types';
import { VERSION } from './version';

export interface CliIO {
  writeStdout?: (chunk: string) => void;
  writeStderr?: (chunk: string) => void;
  cwd?: string;
}

export interface ConvertOutputSummary {
  input: string;
  output: string;
  inputWidth: number;
  inputHeight: number;
  outputWidth: number;
  outputHeight: number;
  snappedWidth: number;
  snappedHeight: number;
  grid: number;
  gridRequested: number | 'auto';
  gridDetected: boolean;
  mode: SnapMode;
  scale: number;
  colors: number;
  despeckled: number;
  trimmed: boolean;
  palette: string | null;
  outline: string | null;
}

export interface ConvertSummary {
  ok: true;
  command: 'convert';
  outputs: ConvertOutputSummary[];
}

export interface SliceFrameSummary {
  name: string;
  file: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SliceSummary {
  ok: true;
  command: 'slice';
  outputs: Array<{
    input: string;
    outputDir: string;
    metadata: string;
    format: MetadataFormat;
    width: number;
    height: number;
    columns: number;
    rows: number;
    frameWidth: number;
    frameHeight: number;
    frameCount: number;
    frames: SliceFrameSummary[];
  }>;
}

export interface PackSummary {
  ok: true;
  command: 'pack';
  outputs: Array<{
    input: string[];
    output: string;
    metadata: string;
    format: MetadataFormat;
    width: number;
    height: number;
    columns: number;
    rows: number;
    cellWidth: number;
    cellHeight: number;
    frameCount: number;
    frames: SpriteFrameRect[];
  }>;
}

export type CliSummary = ConvertSummary | SliceSummary | PackSummary;

interface CommandOptions {
  output?: string;
  grid: string;
  mode: string;
  colors?: string;
  palette?: string;
  metric: string;
  alphaThreshold: string;
  outline?: string;
  outlineMode: string;
  outlineExpand: boolean;
  despeckle: boolean;
  trim: boolean;
  trimPadding?: string;
  scale: string;
  slice?: string;
  tile?: string;
  margin?: string;
  spacing?: string;
  pack: boolean;
  columns?: string;
  padding?: string;
  format?: string;
  fps?: string;
  json: boolean;
}

interface RunContext {
  cwd: string;
  log: (message: string) => void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function normalizeKey(filePath: string): string {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function samePath(first: string, second: string): boolean {
  return normalizeKey(first) === normalizeKey(second);
}

function displayPath(target: string, cwd: string): string {
  const relative = path.relative(cwd, target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    return relative || '.';
  }
  return relative;
}

function isFile(filePath: string): boolean {
  try {
    return statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function isDirectory(filePath: string): boolean {
  try {
    return statSync(filePath).isDirectory();
  } catch {
    return false;
  }
}

function isDirectoryLikeOutput(rawOutput: string, absoluteOutput: string): boolean {
  return (
    /[\\/]$/.test(rawOutput) ||
    rawOutput === '.' ||
    rawOutput === '..' ||
    isDirectory(absoluteOutput)
  );
}

function writeTextFile(filePath: string, content: string): void {
  mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
  writeFileSync(filePath, content, 'utf8');
}

function sanitizeFramePrefix(name: string): string {
  const cleaned = name
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'frame';
}

function comparePaths(first: string, second: string): number {
  return first.localeCompare(second, 'en', { numeric: true, sensitivity: 'base' });
}

// ---------------------------------------------------------------------------
// Input resolution (files, directories, and portable glob expansion)
// ---------------------------------------------------------------------------

function hasGlobMagic(value: string): boolean {
  return value.includes('*') || value.includes('?');
}

function globToRegExp(glob: string): RegExp {
  let pattern = '^';
  for (let i = 0; i < glob.length; i += 1) {
    const char = glob[i] ?? '';
    if (char === '*') {
      if (glob[i + 1] === '*') {
        i += 1;
        if (glob[i + 1] === '/') {
          i += 1;
          pattern += '(?:.*/)?';
        } else {
          pattern += '.*';
        }
      } else {
        pattern += '[^/]*';
      }
    } else if (char === '?') {
      pattern += '[^/]';
    } else {
      pattern += char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  pattern += '$';
  return new RegExp(pattern, process.platform === 'win32' ? 'i' : '');
}

function expandGlob(rawPattern: string, cwd: string): string[] {
  const normalized = rawPattern.replace(/\\/g, '/');
  const segments = normalized.split('/');
  const firstMagic = segments.findIndex((segment) => hasGlobMagic(segment));
  if (firstMagic === -1) return [];

  const prefixSegments = segments.slice(0, firstMagic);
  const globPattern = segments.slice(firstMagic).join('/');
  let root: string;
  if (prefixSegments.length === 0) {
    root = cwd;
  } else {
    const prefix = prefixSegments.join('/');
    const adjusted = /^[A-Za-z]:$/.test(prefix) ? `${prefix}/` : prefix;
    root = path.resolve(cwd, adjusted);
  }
  if (!isDirectory(root)) return [];

  const matcher = globToRegExp(globPattern);
  const maxDepth = globPattern.includes('**') ? Number.POSITIVE_INFINITY : globPattern.split('/').length;
  const matches: string[] = [];

  const walk = (dir: string, relativePrefix: string, depth: number): void => {
    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const entryName = String(entry.name);
      const relative = relativePrefix ? `${relativePrefix}/${entryName}` : entryName;
      const fullPath = path.join(dir, entryName);
      if (entry.isDirectory()) {
        if (depth + 1 < maxDepth) walk(fullPath, relative, depth + 1);
      } else if (entry.isFile()) {
        if (matcher.test(relative)) matches.push(fullPath);
      }
    }
  };

  walk(root, '', 0);
  matches.sort(comparePaths);
  return matches;
}

function resolveInputs(patterns: string[], cwd: string): string[] {
  const resolved: string[] = [];
  const seen = new Set<string>();

  const add = (absolutePath: string): void => {
    const key = normalizeKey(absolutePath);
    if (seen.has(key)) return;
    seen.add(key);
    resolved.push(absolutePath);
  };

  for (const raw of patterns) {
    if (!raw || raw.trim().length === 0) {
      throw new Error('Input path must not be empty.');
    }
    const direct = path.resolve(cwd, raw);
    if (existsSync(direct)) {
      if (isDirectory(direct)) {
        const files = readdirSync(direct, { withFileTypes: true })
          .filter((entry) => entry.isFile() && /\.png$/i.test(String(entry.name)))
          .map((entry) => String(entry.name))
          .sort(comparePaths);
        if (files.length === 0) {
          throw new Error(`No PNG files found in directory "${raw}".`);
        }
        for (const file of files) add(path.join(direct, file));
      } else if (isFile(direct)) {
        if (!/\.png$/i.test(direct)) {
          throw new Error(`Unsupported input "${raw}": pixel-snap accepts PNG files only.`);
        }
        add(direct);
      } else {
        throw new Error(`Input "${raw}" is neither a file nor a directory.`);
      }
      continue;
    }

    if (hasGlobMagic(raw)) {
      const pngFiles = expandGlob(raw, cwd).filter((file) => /\.png$/i.test(file));
      if (pngFiles.length === 0) {
        throw new Error(`No PNG files matched pattern "${raw}".`);
      }
      for (const file of pngFiles) add(file);
      continue;
    }

    throw new Error(`Input file or directory not found: "${raw}".`);
  }

  return resolved;
}

// ---------------------------------------------------------------------------
// Option parsing and validation
// ---------------------------------------------------------------------------

function rangeDescription(min: number, max: number): string {
  return max === Number.MAX_SAFE_INTEGER ? `>= ${min}` : `between ${min} and ${max}`;
}

function parseIntegerOption(
  raw: string,
  flag: string,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
): number {
  const trimmed = raw.trim();
  const value = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(
      `Invalid ${flag} "${raw}": expected an integer ${rangeDescription(min, max)}.`,
    );
  }
  return value;
}

function parseGridOption(raw: string): number | 'auto' {
  const trimmed = raw.trim();
  if (trimmed.toLowerCase() === 'auto') return 'auto';
  const value = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`Invalid --grid "${raw}": expected "auto" or an integer >= 1.`);
  }
  return value;
}

function parseModeOption(raw: string): SnapMode {
  const value = raw.trim().toLowerCase();
  if (value !== 'majority' && value !== 'center') {
    throw new Error(`Invalid --mode "${raw}": expected "majority" or "center".`);
  }
  return value;
}

function parseMetricOption(raw: string): DistanceMetric {
  const value = raw.trim().toLowerCase();
  if (value !== 'euclidean' && value !== 'perceptual') {
    throw new Error(`Invalid --metric "${raw}": expected "euclidean" or "perceptual".`);
  }
  return value;
}

function parseOutlineModeOption(raw: string): OutlineMode {
  const trimmed = raw.trim();
  if (trimmed === '4') return 4;
  if (trimmed === '8') return 8;
  throw new Error(`Invalid --outline-mode "${raw}": expected 4 or 8.`);
}

function parseFormatOption(raw: string | undefined): MetadataFormat {
  if (raw === undefined) return 'phaser';
  const value = raw.trim().toLowerCase();
  if (!isMetadataFormat(value)) {
    throw new Error(
      `Unsupported metadata format "${raw}". Expected one of: ${METADATA_FORMATS.join(', ')}.`,
    );
  }
  return value;
}

function parsePairOption(
  raw: string,
  flag: string,
  firstLabel: string,
  secondLabel: string,
): { first: number; second: number } {
  const match = /^\s*(\d+)\s*[xX×]\s*(\d+)\s*$/.exec(raw);
  if (!match) {
    throw new Error(
      `Invalid ${flag} "${raw}": expected "<${firstLabel}>x<${secondLabel}>", e.g. 4x4.`,
    );
  }
  const first = Number.parseInt(match[1] ?? '', 10);
  const second = Number.parseInt(match[2] ?? '', 10);
  if (!Number.isSafeInteger(first) || first < 1 || !Number.isSafeInteger(second) || second < 1) {
    throw new Error(`Invalid ${flag} "${raw}": both dimensions must be positive integers.`);
  }
  return { first, second };
}

function parseFpsOption(raw: string): number {
  const trimmed = raw.trim();
  const validSyntax = /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(trimmed);
  const value = validSyntax ? Number(trimmed) : Number.NaN;
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Invalid --fps "${raw}": expected a positive number.`);
  }
  return value;
}

function assertNoConvertOptions(opts: CommandOptions, actionLabel: string): void {
  const conflicts: string[] = [];
  if (opts.grid.trim().toLowerCase() !== 'auto') conflicts.push('--grid');
  if (opts.mode.trim().toLowerCase() !== 'majority') conflicts.push('--mode');
  if (opts.colors !== undefined) conflicts.push('--colors');
  if (opts.palette !== undefined) conflicts.push('--palette');
  if (opts.metric.trim().toLowerCase() !== 'euclidean') conflicts.push('--metric');
  if (opts.alphaThreshold.trim() !== '128') conflicts.push('--alpha-threshold');
  if (opts.outline !== undefined) conflicts.push('--outline');
  if (opts.outlineMode.trim() !== '4') conflicts.push('--outline-mode');
  if (opts.outlineExpand) conflicts.push('--outline-expand');
  if (opts.despeckle) conflicts.push('--despeckle');
  if (opts.trim) conflicts.push('--trim');
  if (opts.trimPadding !== undefined) conflicts.push('--trim-padding');
  if (opts.scale.trim() !== '1') conflicts.push('--scale');

  if (conflicts.length > 0) {
    throw new Error(
      `${actionLabel} does not apply image conversion options (${conflicts.join(', ')}). Run conversion and sheet operations separately.`,
    );
  }
}

function resolvePaletteOption(raw: string, cwd: string): string | Palette {
  const trimmed = raw.trim();
  try {
    getBuiltinPalette(trimmed);
    return trimmed;
  } catch {
    // Not a built-in name; fall through to file resolution.
  }
  const candidate = path.resolve(cwd, trimmed);
  if (isFile(candidate)) return candidate;
  return trimmed;
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

function runConvert(inputs: string[], opts: CommandOptions, ctx: RunContext): ConvertSummary {
  if (opts.columns !== undefined) {
    throw new Error('--columns is only valid with --pack.');
  }
  if (opts.padding !== undefined) {
    throw new Error('--padding is only valid with --pack.');
  }
  if (opts.margin !== undefined || opts.spacing !== undefined) {
    throw new Error('--margin and --spacing are only valid with --slice or --tile.');
  }
  if (opts.fps !== undefined) {
    throw new Error('--fps is only valid with --slice, --tile, or --pack.');
  }
  if (opts.format !== undefined) {
    throw new Error('--format is only valid with --slice, --tile, or --pack.');
  }

  const grid = parseGridOption(opts.grid);
  const mode = parseModeOption(opts.mode);
  const metric = parseMetricOption(opts.metric);
  const alphaThreshold = parseIntegerOption(opts.alphaThreshold, '--alpha-threshold', 0, 255);
  const scale = parseIntegerOption(opts.scale, '--scale', 1);
  const colors =
    opts.colors !== undefined
      ? parseIntegerOption(opts.colors, '--colors', 1, 65536)
      : undefined;
  const outlineMode = parseOutlineModeOption(opts.outlineMode);

  if (opts.trimPadding !== undefined && !opts.trim) {
    throw new Error('--trim-padding requires --trim.');
  }
  const trimPadding =
    opts.trimPadding !== undefined
      ? parseIntegerOption(opts.trimPadding, '--trim-padding', 0)
      : undefined;

  if (colors !== undefined && opts.palette !== undefined) {
    throw new Error('Use either --colors or --palette, not both.');
  }
  if (opts.outlineExpand && opts.outline === undefined) {
    throw new Error('--outline-expand requires --outline.');
  }
  if (opts.outline !== undefined) {
    parseHexColor(opts.outline);
  }

  let palette: Palette | undefined;
  if (opts.palette !== undefined) {
    palette = loadPalette(resolvePaletteOption(opts.palette, ctx.cwd));
  }

  const inputFiles = resolveInputs(inputs, ctx.cwd);
  const batch = inputFiles.length > 1 || inputs.length > 1;

  const jobs: Array<{ input: string; output: string }> = [];

  if (!batch) {
    const inputPath = inputFiles[0] as string;
    const base = path.basename(inputPath, path.extname(inputPath));
    let outputPath: string;
    if (opts.output === undefined) {
      outputPath = path.join(path.dirname(inputPath), `${base}.snapped.png`);
    } else {
      const rawOut = opts.output;
      const absoluteOut = path.resolve(ctx.cwd, rawOut);
      if (isDirectoryLikeOutput(rawOut, absoluteOut)) {
        outputPath = path.join(absoluteOut, `${base}.png`);
      } else {
        outputPath = absoluteOut;
      }
    }
    if (samePath(inputPath, outputPath)) {
      throw new Error(
        `Refusing to overwrite the input file "${displayPath(inputPath, ctx.cwd)}". Choose a different output path.`,
      );
    }
    jobs.push({ input: inputPath, output: outputPath });
  } else {
    if (opts.output === undefined) {
      throw new Error('An output directory is required in batch mode (use -o <dir>).');
    }
    const rawOut = opts.output;
    const outDir = path.resolve(ctx.cwd, rawOut);
    if (existsSync(outDir) && !isDirectory(outDir)) {
      throw new Error(`Batch output must be a directory: "${rawOut}" is a file.`);
    }
    const seenOutputs = new Set<string>();
    for (const inputPath of inputFiles) {
      const base = path.basename(inputPath, path.extname(inputPath));
      const outputPath = path.join(outDir, `${base}.png`);
      if (samePath(inputPath, outputPath)) {
        throw new Error(
          `Refusing to overwrite input file "${displayPath(inputPath, ctx.cwd)}". Choose a different output directory.`,
        );
      }
      const key = normalizeKey(outputPath);
      if (seenOutputs.has(key)) {
        throw new Error(
          `Multiple inputs map to the same output file "${base}.png". Rename the inputs or convert them separately.`,
        );
      }
      seenOutputs.add(key);
      jobs.push({ input: inputPath, output: outputPath });
    }
  }

  const outputs: ConvertOutputSummary[] = [];
  for (const job of jobs) {
    const image = readPngFile(job.input);
    const snapOptions: PixelSnapOptions = {
      grid,
      mode,
      metric,
      alphaThreshold,
      scale,
      colors,
      palette,
      outline: opts.outline,
      outlineMode,
      outlineExpand: opts.outlineExpand,
      despeckle: opts.despeckle,
      trim: opts.trim,
      trimPadding: opts.trim ? trimPadding : undefined,
    };
    const { image: result, info } = pixelSnapWithInfo(image, snapOptions);
    writePngFile(job.output, result);

    outputs.push({
      input: job.input,
      output: job.output,
      inputWidth: info.inputWidth,
      inputHeight: info.inputHeight,
      outputWidth: info.outputWidth,
      outputHeight: info.outputHeight,
      snappedWidth: info.snappedWidth,
      snappedHeight: info.snappedHeight,
      grid: info.gridSize,
      gridRequested: info.gridRequested,
      gridDetected: info.gridDetected,
      mode: info.mode,
      scale: info.scale,
      colors: info.colors,
      despeckled: info.despeckled,
      trimmed: info.trimmed,
      palette: opts.palette ?? null,
      outline: opts.outline ?? null,
    });

    const cleanupNotes =
      `${info.despeckled > 0 ? `, ${info.despeckled} despeckled` : ''}` +
      `${info.trimmed ? ', trimmed' : ''}`;
    ctx.log(
      `${displayPath(job.input, ctx.cwd)} -> ${displayPath(job.output, ctx.cwd)} ` +
        `(${info.inputWidth}x${info.inputHeight} -> ${info.outputWidth}x${info.outputHeight}, ` +
        `grid ${info.gridSize}${info.gridDetected ? ' auto' : ''}, ` +
        `${info.colors} color${info.colors === 1 ? '' : 's'}${cleanupNotes})`,
    );
  }

  return { ok: true, command: 'convert', outputs };
}

function runSlice(inputs: string[], opts: CommandOptions, ctx: RunContext): SliceSummary {
  if (opts.slice !== undefined && opts.tile !== undefined) {
    throw new Error('Use either --slice or --tile, not both.');
  }
  if (opts.columns !== undefined) {
    throw new Error('--columns is only valid with --pack.');
  }
  if (opts.padding !== undefined) {
    throw new Error('--padding is only valid with --pack.');
  }
  assertNoConvertOptions(opts, 'Slicing');

  const format = parseFormatOption(opts.format);
  const margin = opts.margin !== undefined ? parseIntegerOption(opts.margin, '--margin', 0) : 0;
  const spacing = opts.spacing !== undefined ? parseIntegerOption(opts.spacing, '--spacing', 0) : 0;
  const duration = opts.fps !== undefined ? 1000 / parseFpsOption(opts.fps) : undefined;
  const inputFiles = resolveInputs(inputs, ctx.cwd);
  if (inputFiles.length !== 1) {
    throw new Error(
      `Slicing requires exactly one input sprite sheet (received ${inputFiles.length} files).`,
    );
  }
  const inputPath = inputFiles[0] as string;
  const base = path.basename(inputPath, path.extname(inputPath));
  const namePrefix = sanitizeFramePrefix(base);

  const sliceOptions: SliceOptions = { namePrefix, margin, spacing };
  if (duration !== undefined) sliceOptions.duration = duration;
  if (opts.slice !== undefined) {
    const parsed = parsePairOption(opts.slice, '--slice', 'cols', 'rows');
    sliceOptions.columns = parsed.first;
    sliceOptions.rows = parsed.second;
  } else {
    const parsed = parsePairOption(opts.tile ?? '', '--tile', 'w', 'h');
    sliceOptions.tileWidth = parsed.first;
    sliceOptions.tileHeight = parsed.second;
  }

  let outputDir: string;
  if (opts.output === undefined) {
    outputDir = path.join(path.dirname(inputPath), `${base}-frames`);
  } else {
    const rawOut = opts.output;
    const absoluteOut = path.resolve(ctx.cwd, rawOut);
    if (existsSync(absoluteOut) ? !isDirectory(absoluteOut) : /\.png$/i.test(rawOut)) {
      throw new Error(`Output for slicing must be a directory (received "${rawOut}").`);
    }
    outputDir = absoluteOut;
  }

  const sheet = readPngFile(inputPath);
  const sliced = sliceSheet(sheet, sliceOptions);

  const frames: SliceFrameSummary[] = [];
  for (const frame of sliced.frames) {
    const filePath = path.join(outputDir, `${frame.name}.png`);
    writePngFile(filePath, frame.image);
    frames.push({
      name: frame.name,
      file: filePath,
      x: frame.x,
      y: frame.y,
      width: frame.width,
      height: frame.height,
    });
  }

  const rects: SpriteFrameRect[] = sliced.frames.map((frame) => {
    const rect: SpriteFrameRect = {
      name: frame.name,
      x: frame.x,
      y: frame.y,
      width: frame.width,
      height: frame.height,
    };
    if (frame.duration !== undefined) rect.duration = frame.duration;
    return rect;
  });
  const metadataPath = path.join(outputDir, `${base}.json`);
  const metadataJson = buildMetadataJson(format, {
    width: sliced.width,
    height: sliced.height,
    frames: rects,
    imageName: path.basename(inputPath),
  });
  writeTextFile(metadataPath, metadataJson);

  ctx.log(
    `Sliced ${displayPath(inputPath, ctx.cwd)} -> ${frames.length} frame${frames.length === 1 ? '' : 's'} ` +
      `(${sliced.columns}x${sliced.rows}, ${sliced.frameWidth}x${sliced.frameHeight}px) in ${displayPath(outputDir, ctx.cwd)}`,
  );
  ctx.log(`Wrote ${displayPath(metadataPath, ctx.cwd)} (${format})`);

  return {
    ok: true,
    command: 'slice',
    outputs: [
      {
        input: inputPath,
        outputDir,
        metadata: metadataPath,
        format,
        width: sliced.width,
        height: sliced.height,
        columns: sliced.columns,
        rows: sliced.rows,
        frameWidth: sliced.frameWidth,
        frameHeight: sliced.frameHeight,
        frameCount: frames.length,
        frames,
      },
    ],
  };
}

function runPack(inputs: string[], opts: CommandOptions, ctx: RunContext): PackSummary {
  assertNoConvertOptions(opts, 'Packing');
  if (opts.margin !== undefined || opts.spacing !== undefined) {
    throw new Error('--margin and --spacing are only valid with --slice or --tile.');
  }
  const format = parseFormatOption(opts.format);
  const columns =
    opts.columns !== undefined
      ? parseIntegerOption(opts.columns, '--columns', 1)
      : undefined;
  const padding =
    opts.padding !== undefined ? parseIntegerOption(opts.padding, '--padding', 0) : undefined;
  const duration = opts.fps !== undefined ? 1000 / parseFpsOption(opts.fps) : undefined;

  const inputFiles = resolveInputs(inputs, ctx.cwd);
  const firstBase = sanitizeFramePrefix(
    path.basename(inputFiles[0] as string, path.extname(inputFiles[0] as string)),
  );

  let outputPath: string;
  if (opts.output === undefined) {
    outputPath = path.join(ctx.cwd, `${firstBase}-sheet.png`);
  } else {
    const rawOut = opts.output;
    const absoluteOut = path.resolve(ctx.cwd, rawOut);
    outputPath = isDirectoryLikeOutput(rawOut, absoluteOut)
      ? path.join(absoluteOut, 'sheet.png')
      : absoluteOut;
  }
  for (const inputPath of inputFiles) {
    if (samePath(inputPath, outputPath)) {
      throw new Error(
        `Refusing to overwrite input file "${displayPath(inputPath, ctx.cwd)}". Choose a different output path.`,
      );
    }
  }
  if (existsSync(outputPath) && isDirectory(outputPath)) {
    throw new Error(`Output for --pack must be a PNG file, not a directory: "${displayPath(outputPath, ctx.cwd)}".`);
  }

  const metadataPath = `${outputPath.replace(/\.png$/i, '')}.json`;

  const frameInputs: PackFrameInput[] = inputFiles.map((filePath) => {
    const rawBase = path.basename(filePath, path.extname(filePath));
    const frameInput: PackFrameInput = {
      image: readPngFile(filePath),
      name: sanitizeFramePrefix(rawBase),
    };
    if (duration !== undefined) frameInput.duration = duration;
    return frameInput;
  });

  const outputName = path.basename(outputPath);
  const packed = packSheet(frameInputs, {
    columns,
    padding,
    imageName: outputName,
  });

  writePngFile(outputPath, packed.image);
  const metadataJson = buildMetadataJson(format, {
    width: packed.width,
    height: packed.height,
    frames: packed.frames,
    imageName: outputName,
  });
  writeTextFile(metadataPath, metadataJson);

  ctx.log(
    `Packed ${frameInputs.length} frame${frameInputs.length === 1 ? '' : 's'} -> ${displayPath(outputPath, ctx.cwd)} ` +
      `(${packed.width}x${packed.height}, ${packed.columns}x${packed.rows} grid)`,
  );
  ctx.log(`Wrote ${displayPath(metadataPath, ctx.cwd)} (${format})`);

  return {
    ok: true,
    command: 'pack',
    outputs: [
      {
        input: inputFiles,
        output: outputPath,
        metadata: metadataPath,
        format,
        width: packed.width,
        height: packed.height,
        columns: packed.columns,
        rows: packed.rows,
        cellWidth: packed.cellWidth,
        cellHeight: packed.cellHeight,
        frameCount: packed.frames.length,
        frames: packed.frames,
      },
    ],
  };
}

function executeCommand(inputs: string[], opts: CommandOptions, ctx: RunContext): CliSummary {
  if (opts.pack && (opts.slice !== undefined || opts.tile !== undefined)) {
    throw new Error('--pack cannot be combined with --slice or --tile.');
  }
  if (opts.pack) return runPack(inputs, opts, ctx);
  if (opts.slice !== undefined || opts.tile !== undefined) return runSlice(inputs, opts, ctx);
  return runConvert(inputs, opts, ctx);
}

// ---------------------------------------------------------------------------
// CLI entry point
// ---------------------------------------------------------------------------

/**
 * Runs the CLI programmatically. Returns the process exit code (0 success,
 * 1 failure) and writes all output through the provided streams.
 */
export async function runCli(argv: string[], io: CliIO = {}): Promise<number> {
  const writeOut = io.writeStdout ?? ((chunk: string) => { process.stdout.write(chunk); });
  const writeErr = io.writeStderr ?? ((chunk: string) => { process.stderr.write(chunk); });
  const cwd = io.cwd ?? process.cwd();
  let jsonRequested = argv.includes('--json');

  const program = new Command();
  program
    .name('pixel-snap')
    .description(
      'Turn blurry, mixel-ridden pixel art into crisp, grid-aligned, palette-quantized sprites and sprite sheets. 100% offline, zero native dependencies.',
    )
    .version(VERSION, '-V, --version', 'output the version number')
    .argument('<inputs...>', 'PNG file(s), directories, or glob patterns')
    .option('-o, --output <path>', 'output PNG file, or output directory for batch/slice/pack')
    .option('-g, --grid <size>', 'pixel block size, or "auto" to detect it', 'auto')
    .option('--mode <mode>', 'snap sampling mode: majority or center', 'majority')
    .option('-c, --colors <n>', 'quantize to N colors using Median-Cut')
    .option('-p, --palette <name|path>', 'built-in palette name or custom .hex/.gpl/.pal file')
    .option('--metric <metric>', 'palette distance metric: euclidean or perceptual', 'euclidean')
    .option('--alpha-threshold <0-255>', 'alpha cutoff for crisp 1-bit transparency', '128')
    .option('--outline <hex>', 'add a 1px outer outline in this color (quote it, e.g. "#141013")')
    .option('--outline-mode <4|8>', 'outline connectivity: 4-way or 8-way', '4')
    .option('--outline-expand', 'expand the canvas by 1px so the outline is never clipped')
    .option('--despeckle', 'remove stray isolated pixels after alpha cleanup', false)
    .option('--trim', 'crop fully transparent borders from the output', false)
    .option('--trim-padding <n>', 'transparent pixels kept around trimmed content (requires --trim)')
    .option('-s, --scale <n>', 'integer nearest-neighbor upscale after snapping', '1')
    .option('--slice <cols>x<rows>', 'slice one sprite sheet into uniform grid frames')
    .option('--tile <w>x<h>', 'slice one sprite sheet into fixed-size tiles')
    .option('--margin <n>', 'transparent outer border to skip when slicing (--slice/--tile only)')
    .option('--spacing <n>', 'transparent gap between sliced cells (--slice/--tile only)')
    .option('--pack', 'pack all inputs into a grid sprite sheet')
    .option('--columns <n>', 'number of columns for --pack')
    .option('--padding <n>', 'transparent pixels between packed cells (--pack only)')
    .option('--format <format>', 'metadata format for --slice/--tile/--pack: phaser, godot, aseprite, unity')
    .option('--fps <n>', 'frame rate used for frame durations in --slice, --tile, and --pack')
    .option('--json', 'print a machine-readable JSON summary to stdout', false)
    .configureOutput({ writeOut, writeErr })
    .addHelpText(
      'after',
      `
Examples:
  # Convert one sprite: auto-detect grid, 32 colors, crisp alpha, 1px outline
  $ pixel-snap hero.png -o hero-clean.png --colors 32 --outline "#141013"

  # Clean stray pixels and tighten the canvas before mapping to a palette
  $ pixel-snap sprite.png -o clean.png --despeckle --trim --palette nyx8

  # Batch convert (globs are expanded internally on every OS)
  $ pixel-snap "./raw/*.png" -o ./clean/ --palette pico8 --scale 2 --json

  # Slice a sheet into frames plus metadata for Godot
  $ pixel-snap sheet.png --slice 4x4 -o ./frames/ --format godot

  # Slice a sheet exported with a 2px margin and 1px gaps at 12 FPS
  $ pixel-snap sheet.png --slice 4x4 --margin 2 --spacing 1 -o ./frames/ --fps 12 --format aseprite

  # Pack frames into a sheet plus metadata for Aseprite at 10 FPS
  $ pixel-snap ./frames/*.png --pack -o sheet.png --columns 4 --padding 1 --fps 10 --format aseprite

Built-in palettes: pico8, gameboy, endesga32, sweetie16, cga, c64, zxspectrum, slso8, nyx8, steam-lords
Palette files:     .hex (Lospec), .gpl (GIMP), .pal (JASC-PAL)
Metadata formats:  phaser (default), godot, aseprite, unity`,
    )
    .exitOverride()
    .action((inputs: string[], opts: CommandOptions) => {
      jsonRequested = Boolean(opts.json);
      const log = (message: string): void => {
        if (!opts.json) writeOut(`${message}\n`);
      };
      const summary = executeCommand(inputs, opts, { cwd, log });
      if (opts.json) {
        writeOut(`${JSON.stringify(summary, null, 2)}\n`);
      }
    });

  try {
    await program.parseAsync(argv, { from: 'user' });
  } catch (error) {
    if (error instanceof CommanderError) {
      if (error.exitCode === 0) return 0;
      // Commander already printed the diagnostic through writeErr.
      return error.exitCode || 1;
    }
    const message = errorMessage(error);
    if (jsonRequested) {
      writeOut(`${JSON.stringify({ ok: false, error: message }, null, 2)}\n`);
    } else {
      writeErr(`pixel-snap: error: ${message}\n`);
    }
    return 1;
  }

  return 0;
}

function isDirectRun(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  let resolved = entry;
  try {
    resolved = realpathSync(entry);
  } catch {
    // Keep the original path when it cannot be resolved.
  }
  const entryName = path.basename(resolved).toLowerCase();
  // Matches `node dist/cli.js`, `npx pixel-snap`, and npm bin symlinks (which
  // resolve to cli.js on POSIX and remain named pixel-snap when copied).
  return /^(?:cli\.(?:js|cjs|mjs|ts)|pixel-snap(?:\.(?:js|cjs|mjs))?)$/.test(entryName);
}

if (isDirectRun()) {
  runCli(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      process.stderr.write(`pixel-snap: fatal: ${errorMessage(error)}\n`);
      process.exitCode = 1;
    });
}
