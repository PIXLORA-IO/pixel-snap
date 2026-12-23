import type { DetectGridOptions, GridDetection, PixelGrid } from '../types';
import { assertInteger, assertPixelGrid } from './utils';

const MIN_CANDIDATE_SIZE = 2;
const MAX_CANDIDATE_SIZE = 64;

/** Minimum boundary-vs-interior edge contrast for any candidate. */
const MIN_CONTRAST = 0.2;
/** Phase 0 must beat the strongest other phase (rejects isolated lucky edges). */
const MIN_PHASE_CONTRAST = 0.05;
/** Strong interior edges mean real detail lives off-grid (native art / mixels). */
const MAX_INTERIOR_RATIO = 1.05;
/** A grid must capture at least this many boundary lines. */
const MIN_ACTIVE_BOUNDARIES = 2;

/** Looser thresholds for anti-aliased / blurred upscales, tested with a band. */
const MIN_BLUR_CONTRAST = 0.25;
const MIN_BAND_CONTRAST = 0.45;
const MIN_BAND_ACTIVE_SLOTS = 8;
const MAX_BAND_FAR_STRONG = 1;
const BLUR_RADII = [1, 2] as const;

const EDGE_ACTIVITY_FLOOR = 4;
const EDGE_ACTIVITY_RATIO = 0.25;
const FAR_EDGE_RATIO = 0.75;
const EPSILON = 1e-9;
const FALLBACK: GridDetection = Object.freeze({ size: 1, confidence: 0, detected: false });

interface AxisProfile {
  /** edges[i] is the average transition between pixel i and i + 1. */
  edges: Float64Array;
  /** Number of pixel positions along the axis. */
  length: number;
  maxEdge: number;
}

interface Candidate {
  size: number;
  contrast: number;
  score: number;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function edgeDistance(data: Uint8ClampedArray, first: number, second: number): number {
  const a1 = data[first + 3] ?? 0;
  const a2 = data[second + 3] ?? 0;
  const f1 = a1 / 255;
  const f2 = a2 / 255;
  const dr = (data[first] ?? 0) * f1 - (data[second] ?? 0) * f2;
  const dg = (data[first + 1] ?? 0) * f1 - (data[second + 1] ?? 0) * f2;
  const db = (data[first + 2] ?? 0) * f1 - (data[second + 2] ?? 0) * f2;
  const da = a1 - a2;
  return Math.sqrt(dr * dr + dg * dg + db * db + da * da);
}

function buildAxisProfiles(image: PixelGrid): [AxisProfile, AxisProfile] {
  const { width, height, data } = image;
  const horizontal = new Float64Array(Math.max(0, width - 1));
  const vertical = new Float64Array(Math.max(0, height - 1));

  // Horizontal transition strength at each column boundary (averaged over rows).
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width * 4;
    for (let x = 1; x < width; x += 1) {
      const next = rowOffset + x * 4;
      horizontal[x - 1] = (horizontal[x - 1] ?? 0) + edgeDistance(data, next - 4, next);
    }
  }
  for (let x = 1; x < width; x += 1) {
    horizontal[x - 1] = (horizontal[x - 1] ?? 0) / height;
  }

  // Vertical transition strength at each row boundary (averaged over columns).
  for (let y = 1; y < height; y += 1) {
    const rowOffset = y * width * 4;
    const previousRowOffset = rowOffset - width * 4;
    for (let x = 0; x < width; x += 1) {
      const next = rowOffset + x * 4;
      vertical[y - 1] = (vertical[y - 1] ?? 0) + edgeDistance(data, previousRowOffset + x * 4, next);
    }
  }
  for (let y = 1; y < height; y += 1) {
    vertical[y - 1] = (vertical[y - 1] ?? 0) / width;
  }

  const maxOf = (values: Float64Array): number => {
    let max = 0;
    for (let i = 0; i < values.length; i += 1) {
      const value = values[i] ?? 0;
      if (value > max) max = value;
    }
    return max;
  };

  return [
    { edges: horizontal, length: width, maxEdge: maxOf(horizontal) },
    { edges: vertical, length: height, maxEdge: maxOf(vertical) },
  ];
}

/**
 * Crisp-grid test: boundaries carry the transitions, interiors are quiet, and
 * the boundary phase clearly beats every other phase. The active-line count
 * rejects sparse images (e.g. a single rectangle) whose two edges happen to
 * land on multiples of a candidate size.
 */
function isCrispGrid(axes: readonly AxisProfile[], size: number, boundaryMean: number): boolean {
  const activityThreshold = Math.max(EDGE_ACTIVITY_FLOOR, EDGE_ACTIVITY_RATIO * boundaryMean);
  let activeBoundaries = 0;
  let maxInterior = 0;

  for (const axis of axes) {
    for (let position = 1; position < axis.length; position += 1) {
      const value = axis.edges[position - 1] ?? 0;
      if (position % size === 0) {
        if (value > activityThreshold) activeBoundaries += 1;
      } else if (value > maxInterior) {
        maxInterior = value;
      }
    }
  }

  return (
    activeBoundaries >= MIN_ACTIVE_BOUNDARIES &&
    maxInterior <= MAX_INTERIOR_RATIO * boundaryMean
  );
}

/**
 * Blur-tolerant test: transitions may smear a pixel or two into the block
 * interior, so compare a band of width +-radius around every boundary against
 * the far interior, and require that strong edges stay inside the band.
 */
function isBlurredGrid(axes: readonly AxisProfile[], size: number): boolean {
  for (const radius of BLUR_RADII) {
    if (size <= 2 * radius + 2) continue;

    let bandSum = 0;
    let bandCount = 0;
    let farSum = 0;
    let farCount = 0;

    for (const axis of axes) {
      for (let position = 1; position < axis.length; position += 1) {
        const value = axis.edges[position - 1] ?? 0;
        const phase = position % size;
        const distance = Math.min(phase, size - phase);
        if (distance <= radius) {
          bandSum += value;
          bandCount += 1;
        } else {
          farSum += value;
          farCount += 1;
        }
      }
    }

    if (bandCount === 0 || farCount === 0) continue;
    const bandMean = bandSum / bandCount;
    const farMean = farSum / farCount;
    if (bandMean <= EPSILON || bandMean <= farMean) continue;

    const bandContrast = (bandMean - farMean) / (bandMean + farMean + EPSILON);
    if (bandContrast < MIN_BAND_CONTRAST) continue;

    let activeSlots = 0;
    for (const axis of axes) {
      const slotThreshold = Math.max(EDGE_ACTIVITY_FLOOR, EDGE_ACTIVITY_RATIO * axis.maxEdge);
      for (let boundary = size; boundary < axis.length; boundary += size) {
        let slotMax = 0;
        const from = Math.max(1, boundary - radius);
        const to = Math.min(axis.length - 1, boundary + radius);
        for (let position = from; position <= to; position += 1) {
          const value = axis.edges[position - 1] ?? 0;
          if (value > slotMax) slotMax = value;
        }
        if (slotMax > slotThreshold) activeSlots += 1;
      }
    }
    if (activeSlots < MIN_BAND_ACTIVE_SLOTS) continue;

    const farThreshold = FAR_EDGE_RATIO * bandMean;
    let farStrong = 0;
    for (const axis of axes) {
      for (let position = 1; position < axis.length; position += 1) {
        const value = axis.edges[position - 1] ?? 0;
        if (value <= farThreshold) continue;
        const phase = position % size;
        const distance = Math.min(phase, size - phase);
        if (distance > radius) farStrong += 1;
      }
    }
    if (farStrong > MAX_BAND_FAR_STRONG) continue;

    return true;
  }

  return false;
}

/**
 * Estimates the pixel-art block size (e.g. 4, 8, 16) from edge periodicity.
 *
 * Every horizontal and vertical color transition is measured with a
 * premultiplied RGBA distance, then candidate grid sizes are scored by asking
 * how strongly transitions concentrate on block boundaries (positions that are
 * multiples of the candidate) while staying absent from block interiors.
 *
 * A candidate is accepted only when it is genuinely periodic:
 *   - the boundary phase dominates both the average interior and the strongest
 *     other phase (so isolated edges that happen to align are rejected),
 *   - no strong transitions sit away from the grid (so native 1x artwork with
 *     detail everywhere falls back to 1), and
 *   - enough distinct boundary lines carry edges (so a lone rectangle cannot
 *     masquerade as a grid).
 *
 * A band-based check additionally accepts anti-aliased or lightly blurred
 * upscales where each transition smears one or two pixels into neighboring
 * blocks. Images without a reliable periodic pattern fall back cleanly to 1.
 */
export function detectGrid(image: PixelGrid, options: DetectGridOptions = {}): GridDetection {
  assertPixelGrid(image);

  const minSize = assertInteger(options.minSize ?? MIN_CANDIDATE_SIZE, 'minSize', MIN_CANDIDATE_SIZE);
  const maxSize = assertInteger(options.maxSize ?? MAX_CANDIDATE_SIZE, 'maxSize', MIN_CANDIDATE_SIZE);
  if (minSize > maxSize) {
    throw new RangeError(`minSize (${minSize}) must be less than or equal to maxSize (${maxSize}).`);
  }

  const { width, height } = image;

  // A block size is only detectable when at least two blocks fit along the
  // shorter image dimension.
  const maxCandidate = Math.min(maxSize, Math.floor(Math.min(width, height) / 2));
  if (maxCandidate < minSize) return { ...FALLBACK };

  const axes = buildAxisProfiles(image);

  let totalSum = 0;
  let totalCount = 0;
  for (const axis of axes) {
    totalCount += axis.edges.length;
    for (let i = 0; i < axis.edges.length; i += 1) totalSum += axis.edges[i] ?? 0;
  }
  if (totalCount === 0 || totalSum <= EPSILON) return { ...FALLBACK };
  const totalMean = totalSum / totalCount;

  let best: Candidate | null = null;

  for (let size = minSize; size <= maxCandidate; size += 1) {
    const phaseSums = new Float64Array(size);
    const phaseCounts = new Int32Array(size);
    let boundarySum = 0;
    let boundaryCount = 0;
    let interiorSum = 0;
    let interiorCount = 0;

    // Transition after pixel column x sits at position x.
    for (const axis of axes) {
      for (let position = 1; position < axis.length; position += 1) {
        const value = axis.edges[position - 1] ?? 0;
        const phase = position % size;
        phaseSums[phase] = (phaseSums[phase] ?? 0) + value;
        phaseCounts[phase] = (phaseCounts[phase] ?? 0) + 1;
        if (phase === 0) {
          boundarySum += value;
          boundaryCount += 1;
        } else {
          interiorSum += value;
          interiorCount += 1;
        }
      }
    }

    if (boundaryCount === 0 || interiorCount === 0) continue;

    const boundaryMean = boundarySum / boundaryCount;
    const interiorMean = interiorSum / interiorCount;
    if (boundaryMean <= EPSILON || boundaryMean <= interiorMean) continue;

    const contrast = (boundaryMean - interiorMean) / (boundaryMean + interiorMean + EPSILON);
    if (contrast < MIN_CONTRAST) continue;

    let maxOtherPhase = 0;
    for (let phase = 1; phase < size; phase += 1) {
      const count = phaseCounts[phase] ?? 0;
      if (count === 0) continue;
      const mean = (phaseSums[phase] ?? 0) / count;
      if (mean > maxOtherPhase) maxOtherPhase = mean;
    }
    const phaseContrast =
      (boundaryMean - maxOtherPhase) / (boundaryMean + maxOtherPhase + EPSILON);

    let valid = false;
    if (phaseContrast >= MIN_PHASE_CONTRAST && isCrispGrid(axes, size, boundaryMean)) {
      valid = true;
    } else if (contrast >= MIN_BLUR_CONTRAST && isBlurredGrid(axes, size)) {
      valid = true;
    }
    if (!valid) continue;

    // Contrast is the primary signal: the true grid keeps transitions out of
    // block interiors. Multiples of the true grid leak real edges into their
    // interiors, while divisors add empty boundary slots; both lower contrast.
    // Coverage breaks exact-block ties in favor of the grid that captures every
    // edge with the fewest empty boundary slots, and smaller sizes win final ties.
    const coverage = boundaryMean / (totalMean + EPSILON);
    const score = contrast * coverage;
    if (
      !best ||
      contrast > best.contrast + EPSILON ||
      (Math.abs(contrast - best.contrast) <= EPSILON && score > best.score + EPSILON)
    ) {
      best = { size, contrast, score };
    }
  }

  if (!best) return { ...FALLBACK };

  const confidence = clamp01((best.contrast - MIN_CONTRAST) / (1 - MIN_CONTRAST));
  return { size: best.size, confidence, detected: true };
}

/**
 * Convenience wrapper around detectGrid that returns only the block size.
 * Falls back to 1 when no reliable periodic grid is found.
 */
export function detectGridSize(image: PixelGrid, options: DetectGridOptions = {}): number {
  return detectGrid(image, options).size;
}
