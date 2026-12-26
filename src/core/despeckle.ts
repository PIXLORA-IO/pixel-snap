import type {
  DespeckleOptions,
  DespeckleResult,
  OutlineMode,
  PixelGrid,
} from '../types';
import { assertInteger, assertPixelGrid, cloneGrid, normalizeAlphaThreshold } from './utils';

const NEIGHBORS_4: ReadonlyArray<readonly [number, number]> = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

const NEIGHBORS_8: ReadonlyArray<readonly [number, number]> = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
];

interface BucketVote {
  count: number;
  sumR: number;
  sumG: number;
  sumB: number;
}

/** 5-bit RGB bucket, matching the grouping used by majority snapping. */
function bucketKey(r: number, g: number, b: number): number {
  return ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
}

function validateConnectivity(connectivity: OutlineMode): OutlineMode {
  if (connectivity !== 4 && connectivity !== 8) {
    throw new RangeError(
      `connectivity must be 4 or 8 (received ${String(connectivity)}).`,
    );
  }
  return connectivity;
}

/**
 * A single despeckle pass. Orphan detection and replacement votes both read
 * the snapshot taken at the start of the pass, so pixel order never matters.
 */
function despecklePass(
  image: PixelGrid,
  cutoff: number,
  minNeighbors: number,
  offsets: ReadonlyArray<readonly [number, number]>,
): { image: PixelGrid; changed: number } {
  const { width, height } = image;
  const src = image.data;
  const output = cloneGrid(image);
  const dst = output.data;
  const total = width * height;

  // Bucket per pixel, or -1 when the pixel is transparent under the cutoff.
  const buckets = new Int32Array(total);
  for (let index = 0; index < total; index += 1) {
    const offset = index * 4;
    buckets[index] =
      (src[offset + 3] ?? 0) >= cutoff
        ? bucketKey(src[offset] ?? 0, src[offset + 1] ?? 0, src[offset + 2] ?? 0)
        : -1;
  }

  const orphan = new Uint8Array(total);
  let orphanCount = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      const bucket = buckets[index] ?? -1;
      if (bucket < 0) continue;

      let same = 0;
      for (const [dx, dy] of offsets) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        if (buckets[ny * width + nx] === bucket) {
          same += 1;
          if (same >= minNeighbors) break;
        }
      }

      if (same < minNeighbors) {
        orphan[index] = 1;
        orphanCount += 1;
      }
    }
  }

  if (orphanCount === 0) return { image: output, changed: 0 };

  let changed = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      if (orphan[index] !== 1) continue;

      const offset = index * 4;
      const ownR = src[offset] ?? 0;
      const ownG = src[offset + 1] ?? 0;
      const ownB = src[offset + 2] ?? 0;

      let neighborCount = 0;
      let transparent = 0;
      const votes = new Map<number, BucketVote>();

      for (const [dx, dy] of offsets) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        neighborCount += 1;
        const neighborIndex = ny * width + nx;
        const bucket = buckets[neighborIndex] ?? -1;
        if (bucket < 0) {
          transparent += 1;
          continue;
        }
        // Other orphans do not vote; only stable neighbors define the fix.
        if (orphan[neighborIndex] === 1) continue;

        const nOffset = neighborIndex * 4;
        const nr = src[nOffset] ?? 0;
        const ng = src[nOffset + 1] ?? 0;
        const nb = src[nOffset + 2] ?? 0;
        const vote = votes.get(bucket);
        if (vote) {
          vote.count += 1;
          vote.sumR += nr;
          vote.sumG += ng;
          vote.sumB += nb;
        } else {
          votes.set(bucket, { count: 1, sumR: nr, sumG: ng, sumB: nb });
        }
      }

      // Isolated canvas pixels (for example a 1x1 image) have nothing to vote.
      if (neighborCount === 0) continue;

      let bestKey = -1;
      let bestVote: BucketVote | null = null;
      let bestDistance = Number.POSITIVE_INFINITY;

      for (const [key, vote] of votes) {
        const avgR = vote.sumR / vote.count;
        const avgG = vote.sumG / vote.count;
        const avgB = vote.sumB / vote.count;
        const dr = avgR - ownR;
        const dg = avgG - ownG;
        const db = avgB - ownB;
        const distance = dr * dr + dg * dg + db * db;

        const better =
          vote.count > (bestVote?.count ?? 0) ||
          (vote.count === (bestVote?.count ?? 0) &&
            (distance < bestDistance - 1e-9 ||
              (Math.abs(distance - bestDistance) <= 1e-9 && key < bestKey)));

        if (better) {
          bestKey = key;
          bestVote = vote;
          bestDistance = distance;
        }
      }

      // Transparent neighbors win ties, mirroring majority snapping.
      if (!bestVote || bestVote.count <= transparent) {
        dst[offset] = 0;
        dst[offset + 1] = 0;
        dst[offset + 2] = 0;
        dst[offset + 3] = 0;
      } else {
        dst[offset] = Math.round(bestVote.sumR / bestVote.count);
        dst[offset + 1] = Math.round(bestVote.sumG / bestVote.count);
        dst[offset + 2] = Math.round(bestVote.sumB / bestVote.count);
        dst[offset + 3] = 255;
      }
      changed += 1;
    }
  }

  return { image: output, changed };
}

/**
 * Removes stray isolated pixels ("orphans") from pixel art.
 *
 * A visible pixel is an orphan when fewer than minNeighbors of its neighbors
 * share its 5-bit RGB bucket. Orphans are removed when transparent neighbors
 * make up at least half of the vote, otherwise they are recolored with the
 * averaged color of the most common stable neighbor bucket (ties prefer the
 * bucket closest to the orphan's own color). Pixels that are already clean
 * are left untouched, and the source image is never mutated.
 */
export function despeckleWithInfo(
  image: PixelGrid,
  options: DespeckleOptions = {},
): DespeckleResult {
  assertPixelGrid(image);
  if (!options || typeof options !== 'object') {
    throw new TypeError('despeckle options must be an object.');
  }

  const minNeighbors = assertInteger(options.minNeighbors ?? 1, 'minNeighbors', 0, 8);
  const connectivity = validateConnectivity(options.connectivity ?? 8);
  const passes = assertInteger(options.passes ?? 1, 'passes', 1);
  const cutoff = normalizeAlphaThreshold(options.alphaThreshold, 128, 'alphaThreshold');
  const offsets = connectivity === 4 ? NEIGHBORS_4 : NEIGHBORS_8;

  let current = cloneGrid(image);
  let changed = 0;
  if (minNeighbors === 0) {
    return { image: current, info: { changed } };
  }

  for (let pass = 0; pass < passes; pass += 1) {
    const result = despecklePass(current, cutoff, minNeighbors, offsets);
    if (result.changed === 0) break;
    changed += result.changed;
    current = result.image;
  }

  return { image: current, info: { changed } };
}

/**
 * Removes stray isolated pixels and returns the cleaned image.
 * See despeckleWithInfo for diagnostics.
 */
export function despeckle(image: PixelGrid, options: DespeckleOptions = {}): PixelGrid {
  return despeckleWithInfo(image, options).image;
}
