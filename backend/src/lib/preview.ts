import { decode as decodeJpeg } from "jpeg-js";
import { rgbaToThumbHash } from "thumbhash";
import { downloadFile } from "./telegram";
import { logger } from "./logger";

// ThumbHash input must fit in 100x100; Telegram's smallest photo size (~90px) usually already does.
const MAX_SIDE = 100;
// The source is Telegram's tiny size; refuse anything big instead of decoding megapixels.
const MAX_SOURCE_BYTES = 64 * 1024;

/** Nearest-neighbour downscale of RGBA pixels so the longest side is at most `maxSide`. */
export function fitRgba(
  width: number,
  height: number,
  rgba: Uint8Array,
  maxSide = MAX_SIDE,
): { width: number; height: number; rgba: Uint8Array } {
  if (width <= maxSide && height <= maxSide) return { width, height, rgba };
  const scale = maxSide / Math.max(width, height);
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(height - 1, Math.floor(y / scale));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(width - 1, Math.floor(x / scale));
      out.set(rgba.subarray((sy * width + sx) * 4, (sy * width + sx) * 4 + 4), (y * w + x) * 4);
    }
  }
  return { width: w, height: h, rgba: out };
}

/** ThumbHash (base64, ~25 bytes) of a JPEG: a compact blur-up placeholder the browser can redraw. */
export function jpegToThumbHash(jpeg: Uint8Array): string {
  const img = decodeJpeg(jpeg, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 1 });
  const { width, height, rgba } = fitRgba(img.width, img.height, img.data);
  return Buffer.from(rgbaToThumbHash(width, height, rgba)).toString("base64");
}

// Best-effort: a missing preview only costs the blur placeholder, so failures resolve to null.
export async function fetchThumbHash(fileId: string): Promise<string | null> {
  try {
    const res = await downloadFile(fileId, { cache: false });
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_SOURCE_BYTES) return null;
    return jpegToThumbHash(bytes);
  } catch (err) {
    logger.warn({ err, fileId }, "preview thumbhash failed");
    return null;
  }
}
