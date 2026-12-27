// The barcode reader for the web app. Loaded with import() only when a scanner opens, so it is not part of the first download.
import { Code128Reader, NotFoundException, OneDReader } from '@zxing/library';
import type { BitArray } from '@zxing/library';

export { HTMLCanvasElementLuminanceSource } from '@zxing/browser';
export { BarcodeFormat, BinaryBitmap, DecodeHintType, GlobalHistogramBinarizer, HybridBinarizer, MultiFormatReader } from '@zxing/library';

/**
 * Fix for a bug in @zxing/library 0.21: while looking for the start of a Code 128 barcode it shortens its list of
 * 6 bar widths to 4 after the first miss (`counters.slice(2)`), so the search fails whenever anything dark comes
 * before the barcode on the line (box edges, text). Long material codes were missed for that reason, while short
 * S/N labels were read by luck. This is the same search as the original ZXing (Java), which keeps all 6 widths.
 */
type Code128Statics = {
  findStartPattern(row: BitArray): Int32Array;
  MAX_AVG_VARIANCE: number; MAX_INDIVIDUAL_VARIANCE: number;
  CODE_START_A: number; CODE_START_C: number; CODE_PATTERNS: Int32Array[];
};
const C = Code128Reader as unknown as Code128Statics;
const variance = (OneDReader as unknown as { patternMatchVariance(c: Int32Array, p: Int32Array, max: number): number }).patternMatchVariance;

export function findCode128Start(row: BitArray): Int32Array {
  const width = row.getSize();
  const rowOffset = row.getNextSet(0);
  let counterPosition = 0;
  const counters = new Int32Array(6);
  let patternStart = rowOffset;
  let isWhite = false;
  for (let i = rowOffset; i < width; i++) {
    if (row.get(i) !== isWhite) {
      counters[counterPosition]++;
    } else {
      if (counterPosition === 5) {
        let bestVariance = C.MAX_AVG_VARIANCE;
        let bestMatch = -1;
        for (let startCode = C.CODE_START_A; startCode <= C.CODE_START_C; startCode++) {
          const v = variance(counters, C.CODE_PATTERNS[startCode], C.MAX_INDIVIDUAL_VARIANCE);
          if (v < bestVariance) { bestVariance = v; bestMatch = startCode; }
        }
        // White space before the start pattern, at least half its width.
        if (bestMatch >= 0 && row.isRange(Math.max(0, patternStart - Math.floor((i - patternStart) / 2)), patternStart, false)) {
          return Int32Array.from([patternStart, i, bestMatch]);
        }
        patternStart += counters[0] + counters[1];
        counters.copyWithin(0, 2, 6);
        counters[4] = 0;
        counters[5] = 0;
        counterPosition--;
      } else {
        counterPosition++;
      }
      counters[counterPosition] = 1;
      isWhite = !isWhite;
    }
  }
  throw new NotFoundException();
}
C.findStartPattern = findCode128Start;
