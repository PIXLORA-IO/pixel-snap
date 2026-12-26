export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface RGBA extends RGB {
  a: number;
}

export interface PaletteColor extends RGB {
  name?: string;
}

export interface Palette {
  name: string;
  colors: PaletteColor[];
}

/**
 * Row-major, 8-bit RGBA image buffer. Every pixel occupies four consecutive
 * bytes (red, green, blue, alpha); the array length is always width * height * 4.
 */
export interface PixelGrid {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export type SnapMode = 'majority' | 'center';

export type DistanceMetric = 'euclidean' | 'perceptual';

export type GridSize = number | 'auto';

export type OutlineMode = 4 | 8;

export type ColorValue = string | RGB;

export type MetadataFormat = 'phaser' | 'godot' | 'aseprite' | 'unity';

export interface DetectGridOptions {
  /** Smallest block size to test. Defaults to 2. */
  minSize?: number;
  /** Largest block size to test. Defaults to 64. */
  maxSize?: number;
}

export interface GridDetection {
  /** Detected block size, or 1 when no periodic grid was found. */
  size: number;
  /** Confidence in the detected grid, from 0 (fallback) to 1 (unambiguous). */
  confidence: number;
  /** False when the detector fell back to 1. */
  detected: boolean;
}

export interface SnapOptions {
  /** Pixel block size to collapse. Use 1 for an identity grid. Defaults to 1. */
  gridSize?: number;
  /** How each block is reduced to one pixel. Defaults to "majority". */
  mode?: SnapMode;
  /** Alpha cutoff (0-255) used to classify pixels as transparent. Defaults to 128. */
  alphaThreshold?: number;
  /** Optional integer nearest-neighbor upscale applied after snapping. Defaults to 1. */
  scale?: number;
}

export interface AlphaCleanupOptions {
  /** Alpha cutoff (0-255). Pixels at or above it become opaque, the rest vanish. Defaults to 128. */
  threshold?: number;
}

export interface DespeckleOptions {
  /**
   * Minimum number of same-color neighbors (counted in the chosen
   * neighborhood) a visible pixel needs to survive. Higher values remove
   * larger specks but may erode 1px line details. Defaults to 1.
   */
  minNeighbors?: number;
  /** Neighborhood connectivity: 4 (orthogonal) or 8 (includes diagonals). Defaults to 8. */
  connectivity?: OutlineMode;
  /** Number of cleanup passes; each pass works on the previous pass result. Defaults to 1. */
  passes?: number;
  /** Alpha cutoff (0-255) used to classify pixels as visible or transparent. Defaults to 128. */
  alphaThreshold?: number;
}

export interface DespeckleInfo {
  /** Number of pixels that were removed or recolored across all passes. */
  changed: number;
}

export interface DespeckleResult {
  image: PixelGrid;
  info: DespeckleInfo;
}

export interface TrimOptions {
  /** Alpha cutoff (0-255) used to decide which pixels count as content. Defaults to 1. */
  alphaThreshold?: number;
  /** Transparent pixels kept around the content on each side (clamped to the source bounds). Defaults to 0. */
  padding?: number;
}

export interface TrimResult {
  image: PixelGrid;
  /** Horizontal offset of the trimmed image inside the source image. */
  x: number;
  /** Vertical offset of the trimmed image inside the source image. */
  y: number;
  width: number;
  height: number;
  /** True when the crop is smaller than the source image. */
  trimmed: boolean;
}

export interface QuantizeOptions {
  /** Number of colors for Median-Cut quantization (1-65536). Mutually exclusive with palette. */
  colors?: number;
  /** Built-in palette name, path to a .hex/.gpl file, or an inline Palette object. */
  palette?: string | Palette;
  /** Distance metric used when mapping to a palette. Defaults to "euclidean". */
  metric?: DistanceMetric;
}

export interface PixelSnapOptions {
  /** Block size, or "auto" to detect it. Defaults to "auto". */
  grid?: GridSize;
  /** Snap sampling mode. Defaults to "majority". */
  mode?: SnapMode;
  /** Integer nearest-neighbor upscale after processing. Defaults to 1. */
  scale?: number;
  /** Alpha cutoff (0-255) for crisp 1-bit transparency. Defaults to 128. */
  alphaThreshold?: number;
  /** Quantize to N colors with Median-Cut. Mutually exclusive with palette. */
  colors?: number;
  /** Map colors to a built-in palette, palette file, or inline Palette. */
  palette?: string | Palette;
  /** Palette distance metric. Defaults to "euclidean". */
  metric?: DistanceMetric;
  /** Outline color. Omit or pass null to disable. */
  outline?: ColorValue | null;
  /** Outline connectivity: 4-way (default) or 8-way. */
  outlineMode?: OutlineMode;
  /** Expand the canvas by 1px on every side so the outline is never clipped. Defaults to false. */
  outlineExpand?: boolean;
  /** Remove stray isolated pixels after alpha cleanup. Pass true for defaults or options. */
  despeckle?: boolean | DespeckleOptions;
  /** Crop fully transparent borders after outlining and before upscaling. Defaults to false. */
  trim?: boolean;
  /** Transparent pixels kept around trimmed content. Requires trim. Defaults to 0. */
  trimPadding?: number;
}

export interface PixelSnapInfo {
  inputWidth: number;
  inputHeight: number;
  outputWidth: number;
  outputHeight: number;
  snappedWidth: number;
  snappedHeight: number;
  gridSize: number;
  gridRequested: GridSize;
  gridDetected: boolean;
  mode: SnapMode;
  scale: number;
  colors: number;
  /** Pixels removed or recolored by despeckle (0 when despeckling is off). */
  despeckled: number;
  /** True when trimming removed at least one transparent border row or column. */
  trimmed: boolean;
}

export interface PixelSnapResult {
  image: PixelGrid;
  info: PixelSnapInfo;
}

export interface SpriteFrameRect {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Frame duration in milliseconds (optional). */
  duration?: number;
}

export interface SpriteFrame extends SpriteFrameRect {
  index: number;
  image: PixelGrid;
}

export interface SlicedSheet {
  width: number;
  height: number;
  columns: number;
  rows: number;
  frameWidth: number;
  frameHeight: number;
  frames: SpriteFrame[];
}

export interface SliceOptions {
  /** Number of equal columns. Must be paired with rows. */
  columns?: number;
  /** Number of equal rows. Must be paired with columns. */
  rows?: number;
  /** Pixel width of each tile. Must be paired with tileHeight. */
  tileWidth?: number;
  /** Pixel height of each tile. Must be paired with tileWidth. */
  tileHeight?: number;
  /** Prefix for generated frame names. Defaults to "frame". */
  namePrefix?: string;
  /** Transparent outer border (in pixels) to skip on every side. Defaults to 0. */
  margin?: number;
  /** Transparent gap (in pixels) between adjacent frame columns and rows. Defaults to 0. */
  spacing?: number;
  /** Frame duration in milliseconds attached to every sliced frame (optional). */
  duration?: number;
}

export interface PackFrameInput {
  image: PixelGrid;
  name?: string;
  /** Frame duration in milliseconds. */
  duration?: number;
}

export interface PackOptions {
  /** Number of columns in the packed grid. Defaults to ceil(sqrt(frameCount)). */
  columns?: number;
  /** Transparent pixels inserted between cells. Defaults to 0. */
  padding?: number;
  /** Prefix for auto-generated frame names. Defaults to "frame". */
  namePrefix?: string;
  /** Texture filename recorded in metadata. Defaults to "sheet.png". */
  imageName?: string;
}

export interface PackedSheet {
  width: number;
  height: number;
  columns: number;
  rows: number;
  cellWidth: number;
  cellHeight: number;
  imageName: string;
  frames: SpriteFrameRect[];
  image: PixelGrid;
}

export interface SpriteSheetLayout {
  width: number;
  height: number;
  frames: SpriteFrameRect[];
  /** Texture filename recorded in metadata. Defaults to "sheet.png". */
  imageName?: string;
  /** Fallback frame duration in milliseconds for engines that require one. Defaults to 100. */
  defaultDuration?: number;
}

export type SpriteMetadata = Record<string, unknown>;
